package com.airouteviva.service;

import com.airouteviva.client.python.dto.VisionAnalysisResponse;
import com.airouteviva.dto.request.ProctoringEventRequest;
import com.airouteviva.dto.request.ResolveIncidentRequest;
import com.airouteviva.dto.response.AIOrchestrationResult;
import com.airouteviva.dto.response.ProctoringEventResponse;
import com.airouteviva.entity.Evidence;
import com.airouteviva.entity.ProctoringEvent;
import com.airouteviva.entity.Student;
import com.airouteviva.entity.VivaSession;
import com.airouteviva.entity.enums.Complexity;
import com.airouteviva.entity.enums.EventSeverity;
import com.airouteviva.entity.enums.IncidentResolutionStatus;
import com.airouteviva.entity.enums.Priority;
import com.airouteviva.entity.enums.ProctoringEventType;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.exception.ResourceNotFoundException;
import com.airouteviva.repository.EvidenceRepository;
import com.airouteviva.repository.ProctoringEventRepository;
import com.airouteviva.repository.StudentRepository;
import com.airouteviva.repository.VivaSessionRepository;
import com.airouteviva.security.AuthenticatedUser;
import com.airouteviva.security.SecurityUtils;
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
    private static final Set<String> ALLOWED_VIDEO_MIME_TYPES = Set.of(
            "video/mp4", "video/webm"
    );
    private static final Map<String, String> MIME_TO_EXTENSION = Map.of(
            "image/jpeg", ".jpg",
            "image/jpg", ".jpg",
            "image/png", ".png",
            "image/webp", ".webp",
            "image/bmp", ".bmp",
            "video/mp4", ".mp4",
            "video/webm", ".webm"
    );

    private final ProctoringEventRepository eventRepository;
    private final EvidenceRepository evidenceRepository;
    private final VivaSessionRepository sessionRepository;
    private final StudentRepository studentRepository;
    private final AIOrchestrationService aiOrchestrationService;
    private final VivaEventPublisher eventPublisher;
    private final String evidenceStoragePath;

    public ProctoringService(
            ProctoringEventRepository eventRepository,
            EvidenceRepository evidenceRepository,
            VivaSessionRepository sessionRepository,
            StudentRepository studentRepository,
            AIOrchestrationService aiOrchestrationService,
            VivaEventPublisher eventPublisher,
            @Value("${app.evidence.storage-path:./data/evidence}") String evidenceStoragePath
    ) {
        this.eventRepository = eventRepository;
        this.evidenceRepository = evidenceRepository;
        this.sessionRepository = sessionRepository;
        this.studentRepository = studentRepository;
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
        return analyzeImageUpload(sessionId, image, referenceImage, eventType, severity, description, true, true);
    }

    @Transactional
    public ProctoringEventResponse analyzeImageUpload(
            String sessionId,
            MultipartFile image,
            MultipartFile referenceImage,
            ProctoringEventType eventType,
            EventSeverity severity,
            String description,
            boolean persistNormal,
            boolean recordIncident
    ) {
        validateSafeSessionId(sessionId);
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());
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
        req.setPersistNormal(persistNormal);
        req.setRecordIncident(recordIncident);
        if (validatedRef != null) {
            req.setReferenceImageBase64(Base64.getEncoder().encodeToString(validatedRef.bytes()));
        }
        return recordEvent(req);
    }

    @Transactional
    public ProctoringEventResponse recordEvent(ProctoringEventRequest request) {
        validateSafeSessionId(request.getSessionId());
        var sessionOpt = sessionRepository.findBySessionId(request.getSessionId());
        sessionOpt.ifPresent(s -> SecurityUtils.assertStudentOwnsResource(s.getStudentId()));

        String eventId = "EVT-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String evidenceId = null;
        String cleanEvidenceBase64 = stripDataUriPrefix(request.getEvidenceBase64());
        String cleanReferenceBase64 = stripDataUriPrefix(request.getReferenceImageBase64());

        byte[] evidenceBytes = null;
        String evidenceMime = null;
        if (cleanEvidenceBase64 != null && !cleanEvidenceBase64.isBlank()) {
            evidenceMime = normalizeMimeType(request.getFileType(), true);
            evidenceBytes = decodeAndValidateBase64(cleanEvidenceBase64, "evidenceBase64");
        }

        // 1. Trigger AI verification workload through Go Router when image payload is attached
        WorkloadType aiWorkload = mapEventToWorkload(request);
        AIOrchestrationResult aiResult = null;
        if (aiWorkload != null && cleanEvidenceBase64 != null && !cleanEvidenceBase64.isBlank()) {
            String candidateId = request.getCandidateId();
            if ((candidateId == null || candidateId.isBlank()) && sessionOpt.isPresent()) {
                candidateId = sessionOpt.get().getStudentId();
            }
            if (candidateId == null || candidateId.isBlank()) {
                candidateId = "candidate";
            }

            // Attach registered enrollment photograph bytes if available on disk for IDENTITY_VERIFICATION
            if (aiWorkload == WorkloadType.IDENTITY_VERIFICATION
                    && (cleanReferenceBase64 == null || cleanReferenceBase64.isBlank())) {
                cleanReferenceBase64 = loadEnrolledPhotoBase64(candidateId);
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

        // 2. Derive authoritative outcome from VisionAnalysisResponse rather than trusting caller label
        ProctoringEventType resolvedType = request.getEventType();
        EventSeverity resolvedSeverity = request.getSeverity() != null ? request.getSeverity() : EventSeverity.INFO;
        String resolvedDesc = request.getDescription() != null ? request.getDescription() : request.getEventType().name();

        if (aiResult != null && aiResult.getExecutionOutput() instanceof VisionAnalysisResponse vr) {
            int faceCount = vr.getFacesDetected() != null ? vr.getFacesDetected() : vr.getFaceCount();
            if (aiWorkload == WorkloadType.IDENTITY_VERIFICATION) {
                if (vr.isVerified()) {
                    resolvedType = ProctoringEventType.IDENTITY_VERIFIED;
                    resolvedSeverity = EventSeverity.INFO;
                    resolvedDesc = String.format(Locale.ROOT, "Local identity verified (similarity=%.3f, method=%s)",
                            vr.getConfidence(), vr.getMethod() != null ? vr.getMethod() : "sface");
                } else {
                    resolvedType = ProctoringEventType.IDENTITY_FAILED;
                    resolvedSeverity = EventSeverity.CRITICAL;
                    resolvedDesc = "Identity verification failed: " + (vr.getReason() != null ? vr.getReason() : vr.getStatus());
                }
            } else if (aiWorkload == WorkloadType.OBJECT_DETECTION) {
                List<String> objs = vr.getDetectedObjects() != null ? vr.getDetectedObjects() : List.of();
                List<String> prohibited = objs.stream()
                        .filter(o -> o != null && !"person".equalsIgnoreCase(o))
                        .toList();
                if (!prohibited.isEmpty()) {
                    resolvedType = ProctoringEventType.UNAUTHORIZED_OBJECT;
                    resolvedSeverity = EventSeverity.CRITICAL;
                    resolvedDesc = "Unauthorized object detected: " + String.join(", ", prohibited);
                } else if (faceCount > 1 || Boolean.TRUE.equals(vr.getMultipleFaces())) {
                    resolvedType = ProctoringEventType.MULTIPLE_FACE;
                    resolvedSeverity = EventSeverity.WARNING;
                    resolvedDesc = "Multiple persons detected (" + faceCount + ")";
                } else {
                    resolvedType = ProctoringEventType.NORMAL;
                    resolvedSeverity = EventSeverity.INFO;
                    resolvedDesc = "Object scan clear (detected=" + objs + ")";
                }
            } else if (aiWorkload == WorkloadType.MULTIPLE_FACE_DETECTION
                    || aiWorkload == WorkloadType.FACE_DETECTION
                    || aiWorkload == WorkloadType.STUDENT_ABSENCE_DETECTION) {
                boolean faceOccluded = Boolean.TRUE.equals(vr.getFaceOccluded()) || "FACE_OCCLUDED".equalsIgnoreCase(vr.getStatus());
                boolean lookingAway = Boolean.TRUE.equals(vr.getLookingAway()) || "LOOKING_AWAY".equalsIgnoreCase(vr.getStatus());

                if (faceCount > 1 || Boolean.TRUE.equals(vr.getMultipleFaces())) {
                    resolvedType = ProctoringEventType.MULTIPLE_FACE;
                    resolvedSeverity = faceCount > 2 ? EventSeverity.CRITICAL : EventSeverity.WARNING;
                    resolvedDesc = "Multiple faces detected (" + faceCount + ")";
                } else if (faceOccluded) {
                    resolvedType = ProctoringEventType.FACE_OCCLUDED;
                    resolvedSeverity = EventSeverity.WARNING;
                    String occDetail = vr.getOcclusionReason() != null && !vr.getOcclusionReason().isBlank()
                            ? " (" + vr.getOcclusionReason() + ")"
                            : "";
                    resolvedDesc = "Face hidden or covered by hand/object" + occDetail;
                } else if (lookingAway) {
                    resolvedType = ProctoringEventType.LOOKING_AWAY;
                    resolvedSeverity = EventSeverity.WARNING;
                    String dir = vr.getGazeDirection() != null && !vr.getGazeDirection().isBlank()
                            ? vr.getGazeDirection()
                            : "AWAY";
                    resolvedDesc = "Candidate turned head away from screen (gaze=" + dir + ")";
                } else if (faceCount == 0) {
                    resolvedType = ProctoringEventType.FACE_ABSENT;
                    resolvedSeverity = EventSeverity.WARNING;
                    resolvedDesc = "No face detected in webcam frame";
                } else {
                    resolvedType = ProctoringEventType.NORMAL;
                    resolvedSeverity = EventSeverity.INFO;
                    resolvedDesc = String.format(Locale.ROOT, "Single face detected (confidence=%.2f)", vr.getConfidence());
                }
            }
        }

        boolean persistNormal = request.getPersistNormal() == null || request.getPersistNormal();
        boolean recordIncident = request.getRecordIncident() == null || request.getRecordIncident();
        boolean shouldPersist = recordIncident && (persistNormal || resolvedType != ProctoringEventType.NORMAL);

        ProctoringEventResponse response;
        if (shouldPersist) {
            if (evidenceBytes != null) {
                evidenceId = persistEvidenceBytes(request.getSessionId(), eventId, evidenceMime, evidenceBytes);
            }
            ProctoringEvent event = new ProctoringEvent(
                    eventId,
                    request.getSessionId(),
                    resolvedType,
                    resolvedSeverity,
                    resolvedDesc,
                    evidenceId
            );
            event = eventRepository.save(event);
            response = mapToResponse(event);
        } else {
            response = new ProctoringEventResponse(
                    null,
                    request.getSessionId(),
                    resolvedType,
                    resolvedSeverity,
                    resolvedDesc,
                    Instant.now(),
                    null,
                    null
            );
        }

        if (aiResult != null) {
            response.setVisionAnalysis(aiResult.getExecutionOutput());
            if (aiResult.getRoutingDecision() != null && aiResult.getRoutingDecision().getSelectedPath() != null) {
                response.setRoutingPath(aiResult.getRoutingDecision().getSelectedPath().name());
            }
        }
        if (shouldPersist) {
            eventPublisher.publishProctoringEvent(request.getSessionId(), eventId, response);
        }

        return response;
    }

    private String loadEnrolledPhotoBase64(String studentId) {
        return studentRepository.findByStudentId(studentId)
                .map(Student::getEnrollmentPhotoPath)
                .filter(path -> path != null && !path.isBlank())
                .map(path -> {
                    try {
                        Path p = Paths.get(path);
                        if (Files.isRegularFile(p)) {
                            return Base64.getEncoder().encodeToString(Files.readAllBytes(p));
                        }
                    } catch (IOException ex) {
                        log.warn("Could not read enrollment photo at {} for student {}: {}", path, studentId, ex.getMessage());
                    }
                    return null;
                })
                .orElse(null);
    }

    private String persistEvidenceBytes(String sessionId, String eventId, String normalizedMime, byte[] data) {
        String evidenceId = "EVD-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String safeExtension = MIME_TO_EXTENSION.getOrDefault(normalizedMime, ".jpg");
        String safeFileName = evidenceId + safeExtension;

        Path baseDir = Paths.get(evidenceStoragePath).toAbsolutePath().normalize();
        Path sessionDir = baseDir.resolve(sessionId).normalize();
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
                    sessionId,
                    eventId,
                    safeFileName,
                    filePath.toString(),
                    normalizedMime,
                    Instant.now()
            );
            evidenceRepository.save(evidence);
            log.info("Saved evidence {} ({} bytes) for event {}", evidenceId, data.length, eventId);
            return evidenceId;
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            log.error("Failed to store evidence file for event {}: {}", eventId, ex.getMessage());
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to persist evidence media");
        }
    }

    @Transactional(readOnly = true)
    public List<ProctoringEventResponse> getEventsForSession(String sessionId) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());
        return eventRepository.findBySessionIdOrderByTimestampAsc(sessionId).stream()
                .map(this::mapToResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public Evidence getEvidenceMetadata(String evidenceId) {
        Evidence evidence = evidenceRepository.findByEvidenceId(evidenceId)
                .orElseThrow(() -> new ResourceNotFoundException("Evidence not found: " + evidenceId));
        sessionRepository.findBySessionId(evidence.getSessionId())
                .ifPresent(s -> SecurityUtils.assertStudentOwnsResource(s.getStudentId()));
        return evidence;
    }

    @Transactional(readOnly = true)
    public Resource getEvidenceFile(String evidenceId) {
        Evidence evidence = getEvidenceMetadata(evidenceId);

        File file = new File(evidence.getFilePath());
        if (!file.exists()) {
            throw new ResourceNotFoundException("Evidence file on disk not found for ID: " + evidenceId);
        }

        return new FileSystemResource(file);
    }

    @Transactional
    public ProctoringEventResponse attachEvidenceClip(String eventId, MultipartFile clip) {
        ProctoringEvent event = eventRepository.findByEventId(eventId)
                .orElseThrow(() -> new ResourceNotFoundException("Proctoring event not found: " + eventId));
        sessionRepository.findBySessionId(event.getSessionId())
                .ifPresent(s -> SecurityUtils.assertStudentOwnsResource(s.getStudentId()));

        ValidatedMedia validatedClip = validateMultipartVideoClip(clip);
        String clipEvidenceId = persistEvidenceBytes(
                event.getSessionId(),
                event.getEventId(),
                validatedClip.mimeType(),
                validatedClip.bytes()
        );
        event.setClipEvidenceId(clipEvidenceId);
        event = eventRepository.save(event);
        ProctoringEventResponse response = mapToResponse(event);
        eventPublisher.publishProctoringEvent(event.getSessionId(), event.getEventId(), response);
        return response;
    }

    @Transactional
    public ProctoringEventResponse resolveIncident(String eventId, ResolveIncidentRequest request) {
        ProctoringEvent event = eventRepository.findByEventId(eventId)
                .orElseThrow(() -> new ResourceNotFoundException("Proctoring event not found: " + eventId));
        IncidentResolutionStatus targetStatus = request.getStatus();
        event.setResolutionStatus(targetStatus);
        if (targetStatus == IncidentResolutionStatus.OPEN) {
            event.setResolvedBy(null);
            event.setResolvedAt(null);
        } else {
            String actor = SecurityUtils.getCurrentUser()
                    .map(AuthenticatedUser::getUsername)
                    .orElse("management");
            event.setResolvedBy(actor);
            event.setResolvedAt(Instant.now());
        }
        event.setResolutionNote(request.getResolutionNote() != null ? request.getResolutionNote().trim() : null);
        event = eventRepository.save(event);
        ProctoringEventResponse response = mapToResponse(event);
        eventPublisher.publishProctoringEvent(event.getSessionId(), event.getEventId(), response);
        return response;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> publishLiveTelemetry(String sessionId, Map<String, Object> rawTelemetry) {
        validateSafeSessionId(sessionId);
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());

        Map<String, Object> payload = new HashMap<>();
        if (rawTelemetry != null) {
            payload.putAll(rawTelemetry);
        }
        payload.put("telemetry", true);
        payload.put("sessionId", sessionId);
        payload.put("studentId", session.getStudentId());
        payload.put("updatedAt", Instant.now().toString());
        eventPublisher.publishProctoringEvent(sessionId, null, payload);
        return payload;
    }

    private WorkloadType mapEventToWorkload(ProctoringEventRequest req) {
        return switch (req.getEventType()) {
            case IDENTITY_VERIFIED, IDENTITY_FAILED -> WorkloadType.IDENTITY_VERIFICATION;
            case FACE_ABSENT, FACE_OCCLUDED, LOOKING_AWAY -> WorkloadType.FACE_DETECTION;
            case MULTIPLE_FACE -> WorkloadType.MULTIPLE_FACE_DETECTION;
            case UNAUTHORIZED_OBJECT -> WorkloadType.OBJECT_DETECTION;
            default -> null;
        };
    }

    private ProctoringEventResponse mapToResponse(ProctoringEvent event) {
        String evidenceUrl = event.getEvidenceId() != null
                ? "/api/proctoring/evidence/" + event.getEvidenceId()
                : null;
        String clipUrl = event.getClipEvidenceId() != null
                ? "/api/proctoring/evidence/" + event.getClipEvidenceId()
                : null;

        ProctoringEventResponse resp = new ProctoringEventResponse(
                event.getEventId(),
                event.getSessionId(),
                event.getEventType(),
                event.getSeverity(),
                event.getDescription(),
                event.getTimestamp(),
                event.getEvidenceId(),
                evidenceUrl
        );
        resp.setClipEvidenceId(event.getClipEvidenceId());
        resp.setClipEvidenceUrl(clipUrl);
        resp.setResolutionStatus(event.getResolutionStatus() != null ? event.getResolutionStatus() : IncidentResolutionStatus.OPEN);
        resp.setResolvedBy(event.getResolvedBy());
        resp.setResolvedAt(event.getResolvedAt());
        resp.setResolutionNote(event.getResolutionNote());
        return resp;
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

    private ValidatedMedia validateMultipartVideoClip(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("clip file must not be empty");
        }
        if (file.getSize() > MAX_EVIDENCE_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "clip exceeds 10 MB limit");
        }
        String rawCt = file.getContentType();
        String normalized = (rawCt == null || rawCt.isBlank())
                ? "video/webm"
                : rawCt.split(";")[0].trim().toLowerCase(Locale.ROOT);

        if (!ALLOWED_VIDEO_MIME_TYPES.contains(normalized) && !"application/octet-stream".equals(normalized)) {
            throw new IllegalArgumentException("Unsupported video clip content type: " + normalized);
        }

        String originalName = file.getOriginalFilename();
        if (originalName != null && !originalName.isBlank()) {
            String lower = originalName.toLowerCase(Locale.ROOT);
            boolean validExt = lower.endsWith(".webm") || lower.endsWith(".mp4");
            if (!validExt) {
                throw new IllegalArgumentException("Unsupported video clip extension (expected .webm or .mp4)");
            }
            if ("application/octet-stream".equals(normalized)) {
                normalized = lower.endsWith(".mp4") ? "video/mp4" : "video/webm";
            }
        } else if ("application/octet-stream".equals(normalized)) {
            normalized = "video/webm";
        }

        try {
            byte[] bytes = file.getBytes();
            if (bytes.length == 0) {
                throw new IllegalArgumentException("clip file is empty");
            }
            if (bytes.length > MAX_EVIDENCE_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "clip exceeds 10 MB limit");
            }
            return new ValidatedMedia(bytes, normalized);
        } catch (IOException ex) {
            throw new IllegalArgumentException("Could not read uploaded video clip");
        }
    }

    private String normalizeMimeType(String contentType, boolean allowVideo) {
        if (contentType == null || contentType.isBlank()) {
            return "image/jpeg";
        }
        String normalized = contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (ALLOWED_IMAGE_MIME_TYPES.contains(normalized) || (allowVideo && ALLOWED_VIDEO_MIME_TYPES.contains(normalized))) {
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

    private record ValidatedMedia(byte[] bytes, String mimeType) {
    }
}
