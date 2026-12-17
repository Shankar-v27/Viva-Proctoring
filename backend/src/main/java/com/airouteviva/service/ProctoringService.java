package com.airouteviva.service;

import com.airouteviva.dto.request.ProctoringEventRequest;
import com.airouteviva.dto.response.AIOrchestrationResult;
import com.airouteviva.dto.response.ProctoringEventResponse;
import com.airouteviva.entity.Evidence;
import com.airouteviva.entity.ProctoringEvent;
import com.airouteviva.entity.VivaSession;
import com.airouteviva.entity.enums.Complexity;
import com.airouteviva.entity.enums.EventSeverity;
import com.airouteviva.entity.enums.Priority;
import com.airouteviva.entity.enums.ProctoringEventType;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.exception.ResourceNotFoundException;
import com.airouteviva.repository.EvidenceRepository;
import com.airouteviva.repository.ProctoringEventRepository;
import com.airouteviva.repository.VivaSessionRepository;
import com.airouteviva.websocket.VivaEventPublisher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
public class ProctoringService {

    private static final Logger log = LoggerFactory.getLogger(ProctoringService.class);
    private static final Pattern SAFE_SESSION_ID = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    private static final long MAX_EVIDENCE_BYTES = 10L * 1024 * 1024;
    private static final Set<String> ALLOWED_IMAGE_MIME_TYPES = Set.of(
            "image/jpeg", "image/jpg", "image/png", "image/webp", "image/bmp"
    );
    private static final Map<String, String> MIME_TO_EXTENSION = Map.of(
            "image/jpeg", ".jpg",
            "image/jpg", ".jpg",
            "image/png", ".png",
            "image/webp", ".webp",
            "image/bmp", ".bmp",
            "video/mp4", ".mp4"
    );

    private final ProctoringEventRepository eventRepository;
    private final EvidenceRepository evidenceRepository;
    private final VivaSessionRepository sessionRepository;
    private final AIOrchestrationService aiOrchestrationService;
    private final VivaEventPublisher eventPublisher;
    private final String evidenceStoragePath;

    public ProctoringService(
            ProctoringEventRepository eventRepository,
            EvidenceRepository evidenceRepository,
            VivaSessionRepository sessionRepository,
            AIOrchestrationService aiOrchestrationService,
            VivaEventPublisher eventPublisher,
            @Value("${app.evidence.storage-path:./data/evidence}") String evidenceStoragePath
    ) {
        this.eventRepository = eventRepository;
        this.evidenceRepository = evidenceRepository;
        this.sessionRepository = sessionRepository;
        this.aiOrchestrationService = aiOrchestrationService;
        this.eventPublisher = eventPublisher;
        this.evidenceStoragePath = evidenceStoragePath;
        initStorageDirectory();
    }

    private void initStorageDirectory() {
        try {
            Files.createDirectories(Paths.get(evidenceStoragePath));
        } catch (IOException e) {
            log.error("Could not initialize evidence directory: {}", e.getMessage());
        }
    }

    @Transactional
    public ProctoringEventResponse analyzeImageUpload(
            String sessionId,
            MultipartFile image,
            MultipartFile referenceImage,
            ProctoringEventType eventType,
            EventSeverity severity,
            String description
    ) {
        validateSafeSessionId(sessionId);
        if (!sessionRepository.existsBySessionId(sessionId)) {
            throw new ResourceNotFoundException("Session not found: " + sessionId);
        }
        if (eventType == null) {
            throw new IllegalArgumentException("eventType is required");
        }
        ValidatedImage validatedImage = validateMultipartImage(image, "image");
        ValidatedImage validatedRef = (referenceImage != null && !referenceImage.isEmpty())
                ? validateMultipartImage(referenceImage, "referenceImage")
                : null;

        ProctoringEventRequest req = new ProctoringEventRequest(
                sessionId,
                eventType,
                severity != null ? severity : EventSeverity.INFO,
                description
        );
        req.setEvidenceBase64(Base64.getEncoder().encodeToString(validatedImage.bytes()));
        req.setFileType(validatedImage.mimeType());
        if (validatedRef != null) {
            req.setReferenceImageBase64(Base64.getEncoder().encodeToString(validatedRef.bytes()));
        }
        return recordEvent(req);
    }

    @Transactional
    public ProctoringEventResponse recordEvent(ProctoringEventRequest request) {
        validateSafeSessionId(request.getSessionId());

        String eventId = "EVT-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String evidenceId = null;
        String cleanEvidenceBase64 = stripDataUriPrefix(request.getEvidenceBase64());
        String cleanReferenceBase64 = stripDataUriPrefix(request.getReferenceImageBase64());

        // 1. Validate & store evidence safely without trusting client filenames
        if (cleanEvidenceBase64 != null && !cleanEvidenceBase64.isBlank()) {
            String normalizedMime = normalizeMimeType(request.getFileType(), true);
            byte[] data = decodeAndValidateBase64(cleanEvidenceBase64, "evidenceBase64");

            evidenceId = "EVD-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
            String safeExtension = MIME_TO_EXTENSION.getOrDefault(normalizedMime, ".jpg");
            String safeFileName = evidenceId + safeExtension;

            Path baseDir = Paths.get(evidenceStoragePath).toAbsolutePath().normalize();
            Path sessionDir = baseDir.resolve(request.getSessionId()).normalize();
            if (!sessionDir.startsWith(baseDir)) {
                throw new IllegalArgumentException("Invalid session storage path");
            }

            try {
                Files.createDirectories(sessionDir);
                Path filePath = sessionDir.resolve(safeFileName).normalize();
                if (!filePath.startsWith(sessionDir)) {
                    throw new IllegalArgumentException("Invalid evidence file path");
                }
                Files.write(filePath, data);

                Evidence evidence = new Evidence(
                        evidenceId,
                        request.getSessionId(),
                        eventId,
                        safeFileName,
                        filePath.toString(),
                        normalizedMime,
                        Instant.now()
                );
                evidenceRepository.save(evidence);
                log.info("Saved evidence {} ({} bytes) for event {}", evidenceId, data.length, eventId);
            } catch (IllegalArgumentException ex) {
                throw ex;
            } catch (Exception ex) {
                log.error("Failed to store evidence file for event {}: {}", eventId, ex.getMessage());
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to persist evidence media");
            }
        }

        // 2. Trigger AI verification workload through Go Router when image payload is attached
        WorkloadType aiWorkload = mapEventToWorkload(request);
        AIOrchestrationResult aiResult = null;
        if (aiWorkload != null && cleanEvidenceBase64 != null && !cleanEvidenceBase64.isBlank()) {
            String candidateId = request.getCandidateId();
            if (candidateId == null || candidateId.isBlank()) {
                candidateId = sessionRepository.findBySessionId(request.getSessionId())
                        .map(VivaSession::getStudentId)
                        .orElse("candidate");
            }
            Map<String, Object> visionPayload = new HashMap<>();
            visionPayload.put("imageBase64", cleanEvidenceBase64);
            visionPayload.put("candidateId", candidateId);
            if (cleanReferenceBase64 != null && !cleanReferenceBase64.isBlank()) {
                decodeAndValidateBase64(cleanReferenceBase64, "referenceImageBase64");
                visionPayload.put("referenceImageBase64", cleanReferenceBase64);
            }
            if (request.getDescription() != null && !request.getDescription().isBlank()) {
                visionPayload.put("description", request.getDescription());
            }

            aiResult = aiOrchestrationService.orchestrateAIRequest(
                    request.getSessionId(),
                    aiWorkload,
                    Complexity.LOW,
                    Priority.HIGH,
                    visionPayload
            );
        } else if (aiWorkload != null) {
            log.debug("Skipping remote Python vision call for event {} without attached image payload", eventId);
        }

        // 3. Save proctoring event
        ProctoringEvent event = new ProctoringEvent(
                eventId,
                request.getSessionId(),
                request.getEventType(),
                request.getSeverity() != null ? request.getSeverity() : EventSeverity.INFO,
                request.getDescription() != null ? request.getDescription() : request.getEventType().name(),
                evidenceId
        );
        event = eventRepository.save(event);

        ProctoringEventResponse response = mapToResponse(event);
        if (aiResult != null) {
            response.setVisionAnalysis(aiResult.getExecutionOutput());
            if (aiResult.getRoutingDecision() != null && aiResult.getRoutingDecision().getSelectedPath() != null) {
                response.setRoutingPath(aiResult.getRoutingDecision().getSelectedPath().name());
            }
        }
        eventPublisher.publishProctoringEvent(request.getSessionId(), eventId, response);

        return response;
    }

    @Transactional(readOnly = true)
    public List<ProctoringEventResponse> getEventsForSession(String sessionId) {
        if (!sessionRepository.existsBySessionId(sessionId)) {
            throw new ResourceNotFoundException("Session not found: " + sessionId);
        }
        return eventRepository.findBySessionIdOrderByTimestampAsc(sessionId).stream()
                .map(this::mapToResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public Resource getEvidenceFile(String evidenceId) {
        Evidence evidence = evidenceRepository.findByEvidenceId(evidenceId)
                .orElseThrow(() -> new ResourceNotFoundException("Evidence not found: " + evidenceId));

        File file = new File(evidence.getFilePath());
        if (!file.exists()) {
            throw new ResourceNotFoundException("Evidence file on disk not found for ID: " + evidenceId);
        }

        return new FileSystemResource(file);
    }

    private WorkloadType mapEventToWorkload(ProctoringEventRequest req) {
        return switch (req.getEventType()) {
            case IDENTITY_VERIFIED, IDENTITY_FAILED -> WorkloadType.IDENTITY_VERIFICATION;
            case FACE_ABSENT -> WorkloadType.FACE_DETECTION;
            case MULTIPLE_FACE -> WorkloadType.MULTIPLE_FACE_DETECTION;
            case UNAUTHORIZED_OBJECT -> WorkloadType.OBJECT_DETECTION;
            default -> null;
        };
    }

    private ProctoringEventResponse mapToResponse(ProctoringEvent event) {
        String evidenceUrl = event.getEvidenceId() != null
                ? "/api/proctoring/evidence/" + event.getEvidenceId()
                : null;

        return new ProctoringEventResponse(
                event.getEventId(),
                event.getSessionId(),
                event.getEventType(),
                event.getSeverity(),
                event.getDescription(),
                event.getTimestamp(),
                event.getEvidenceId(),
                evidenceUrl
        );
    }

    private void validateSafeSessionId(String sessionId) {
        if (sessionId == null || !SAFE_SESSION_ID.matcher(sessionId).matches()) {
            throw new IllegalArgumentException("Invalid sessionId format");
        }
    }

    private ValidatedImage validateMultipartImage(MultipartFile file, String fieldName) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException(fieldName + " file must not be empty");
        }
        if (file.getSize() > MAX_EVIDENCE_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, fieldName + " exceeds 10 MB limit");
        }
        String mimeType = normalizeMimeType(file.getContentType(), false);
        String originalName = file.getOriginalFilename();
        if (originalName != null && !originalName.isBlank()) {
            String lower = originalName.toLowerCase(Locale.ROOT);
            boolean validExt = lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")
                    || lower.endsWith(".webp") || lower.endsWith(".bmp");
            if (!validExt) {
                throw new IllegalArgumentException("Unsupported image extension for " + fieldName);
            }
            if ("application/octet-stream".equalsIgnoreCase(file.getContentType())) {
                mimeType = inferImageMimeFromFilename(lower);
            }
        }
        try {
            byte[] bytes = file.getBytes();
            if (bytes.length == 0) {
                throw new IllegalArgumentException(fieldName + " file is empty");
            }
            if (bytes.length > MAX_EVIDENCE_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, fieldName + " exceeds 10 MB limit");
            }
            return new ValidatedImage(bytes, mimeType);
        } catch (IOException ex) {
            throw new IllegalArgumentException("Could not read uploaded " + fieldName);
        }
    }

    private String normalizeMimeType(String contentType, boolean allowVideo) {
        if (contentType == null || contentType.isBlank()) {
            return "image/jpeg";
        }
        String normalized = contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (ALLOWED_IMAGE_MIME_TYPES.contains(normalized) || (allowVideo && "video/mp4".equals(normalized))) {
            return normalized;
        }
        if ("application/octet-stream".equals(normalized)) {
            return normalized;
        }
        throw new IllegalArgumentException("Unsupported media content type: " + normalized);
    }

    private String inferImageMimeFromFilename(String lowerName) {
        if (lowerName.endsWith(".png")) return "image/png";
        if (lowerName.endsWith(".webp")) return "image/webp";
        if (lowerName.endsWith(".bmp")) return "image/bmp";
        return "image/jpeg";
    }

    private String stripDataUriPrefix(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("data:") && trimmed.contains(",")) {
            return trimmed.substring(trimmed.indexOf(',') + 1).trim();
        }
        return trimmed;
    }

    private byte[] decodeAndValidateBase64(String cleanBase64, String fieldName) {
        byte[] decoded;
        try {
            decoded = Base64.getDecoder().decode(cleanBase64);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Invalid base64 encoding for " + fieldName);
        }
        if (decoded.length == 0) {
            throw new IllegalArgumentException(fieldName + " decoded to 0 bytes");
        }
        if (decoded.length > MAX_EVIDENCE_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, fieldName + " exceeds 10 MB limit");
        }
        return decoded;
    }

    private record ValidatedImage(byte[] bytes, String mimeType) {
    }
}
