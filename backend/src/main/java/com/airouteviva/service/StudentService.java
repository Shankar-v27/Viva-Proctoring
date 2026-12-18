package com.airouteviva.service;

import com.airouteviva.dto.request.CreateStudentRequest;
import com.airouteviva.dto.request.UpdateStudentRequest;
import com.airouteviva.dto.response.StudentResponse;
import com.airouteviva.entity.Student;
import com.airouteviva.exception.DuplicateResourceException;
import com.airouteviva.exception.ResourceNotFoundException;
import com.airouteviva.repository.StudentRepository;
import com.airouteviva.repository.UserRepository;
import com.airouteviva.security.SecurityUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

@Service
public class StudentService {

    private static final Logger log = LoggerFactory.getLogger(StudentService.class);
    private static final Pattern SAFE_STUDENT_ID = Pattern.compile("^[A-Za-z0-9_-]{2,64}$");
    private static final long MAX_PHOTO_BYTES = 10L * 1024 * 1024;
    private static final Map<String, String> ALLOWED_IMAGE_MIME = Map.of(
            "image/jpeg", ".jpg",
            "image/jpg", ".jpg",
            "image/png", ".png",
            "image/webp", ".webp"
    );

    private final StudentRepository studentRepository;
    private final UserRepository userRepository;
    private final AuthService authService;
    private final String evidenceStoragePath;

    public StudentService(
            StudentRepository studentRepository,
            UserRepository userRepository,
            AuthService authService,
            @Value("${app.evidence.storage-path:./data/evidence}") String evidenceStoragePath
    ) {
        this.studentRepository = studentRepository;
        this.userRepository = userRepository;
        this.authService = authService;
        this.evidenceStoragePath = evidenceStoragePath;
    }

    @Transactional
    public StudentResponse createStudent(CreateStudentRequest request) {
        String studentId = request.getStudentId().trim();
        if (studentRepository.existsByStudentId(studentId)) {
            throw new DuplicateResourceException("Student with ID " + studentId + " already exists");
        }

        Student student = new Student(studentId, request.getName().trim());
        student.setEmail(trimOrNull(request.getEmail()));
        student.setDepartment(trimOrNull(request.getDepartment()));
        student.setActive(true);
        student = studentRepository.save(student);
        authService.provisionStudentUserIfAbsent(student, request.getPassword());
        log.info("Created student: id={}, name={}", student.getStudentId(), student.getName());

        return mapToResponse(student);
    }

    @Transactional
    public Map<String, Object> bulkCreateFromCsv(MultipartFile csvFile) {
        if (csvFile == null || csvFile.isEmpty()) {
            throw new IllegalArgumentException("CSV file is required");
        }
        List<StudentResponse> created = new ArrayList<>();
        List<String> skipped = new ArrayList<>();

        try (BufferedReader reader = new BufferedReader(new InputStreamReader(csvFile.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            boolean headerChecked = false;
            while ((line = reader.readLine()) != null) {
                String trimmed = line.trim();
                if (trimmed.isEmpty()) continue;
                String[] parts = trimmed.split(",", -1);
                if (!headerChecked) {
                    headerChecked = true;
                    String firstCol = parts[0].trim().toLowerCase(Locale.ROOT);
                    if (firstCol.equals("studentid") || firstCol.equals("student_id") || firstCol.equals("id")) {
                        continue;
                    }
                }
                if (parts.length < 2) {
                    skipped.add("Malformed row: " + trimmed);
                    continue;
                }
                String studentId = parts[0].trim();
                String name = parts[1].trim();
                String email = parts.length > 2 ? trimOrNull(parts[2]) : null;
                String department = parts.length > 3 ? trimOrNull(parts[3]) : null;
                String password = parts.length > 4 ? trimOrNull(parts[4]) : null;

                if (studentId.isEmpty() || name.isEmpty()) {
                    skipped.add("Missing studentId/name: " + trimmed);
                    continue;
                }
                if (studentRepository.existsByStudentId(studentId)) {
                    skipped.add("Already exists: " + studentId);
                    continue;
                }
                CreateStudentRequest req = new CreateStudentRequest(studentId, name);
                req.setEmail(email);
                req.setDepartment(department);
                req.setPassword(password);
                created.add(createStudent(req));
            }
        } catch (IOException ex) {
            throw new IllegalArgumentException("Failed to read CSV file: " + ex.getMessage());
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("createdCount", created.size());
        summary.put("skippedCount", skipped.size());
        summary.put("created", created);
        summary.put("skipped", skipped);
        return summary;
    }

    @Transactional
    public StudentResponse updateStudent(String studentId, UpdateStudentRequest request) {
        Student student = studentRepository.findByStudentId(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found with ID: " + studentId));

        if (request.getName() != null && !request.getName().isBlank()) {
            student.setName(request.getName().trim());
        }
        if (request.getEmail() != null) {
            student.setEmail(trimOrNull(request.getEmail()));
        }
        if (request.getDepartment() != null) {
            student.setDepartment(trimOrNull(request.getDepartment()));
        }
        if (request.getActive() != null) {
            student.setActive(request.getActive());
        }
        student = studentRepository.save(student);

        final Student updated = student;
        userRepository.findByStudentId(studentId).ifPresent(user -> {
            user.setFullName(updated.getName());
            user.setEmail(updated.getEmail());
            user.setActive(updated.isActive());
            userRepository.save(user);
        });

        return mapToResponse(student);
    }

    @Transactional
    public StudentResponse uploadEnrollmentPhoto(String studentId, MultipartFile photo) {
        if (!SAFE_STUDENT_ID.matcher(studentId).matches()) {
            throw new IllegalArgumentException("Invalid studentId format");
        }
        Student student = studentRepository.findByStudentId(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found with ID: " + studentId));

        if (photo == null || photo.isEmpty()) {
            throw new IllegalArgumentException("Enrollment photo is required");
        }
        if (photo.getSize() > MAX_PHOTO_BYTES) {
            throw new IllegalArgumentException("Enrollment photo exceeds 10 MB limit");
        }

        String contentType = photo.getContentType() == null ? "" : photo.getContentType().toLowerCase(Locale.ROOT);
        String ext = ALLOWED_IMAGE_MIME.get(contentType);
        if (ext == null) {
            throw new IllegalArgumentException("Unsupported image format. Allowed: JPEG, PNG, WEBP");
        }

        Path baseDir = Paths.get(evidenceStoragePath, "enrolled_faces").toAbsolutePath().normalize();
        Path target = baseDir.resolve(studentId + ext).normalize();
        if (!target.startsWith(baseDir)) {
            throw new IllegalArgumentException("Unsafe target path");
        }

        try {
            Files.createDirectories(baseDir);
            Files.write(target, photo.getBytes());
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to persist enrollment photo: " + ex.getMessage());
        }

        student.setEnrollmentPhotoPath(target.toString());
        student = studentRepository.save(student);
        log.info("Stored enrollment photo for student {}", studentId);
        return mapToResponse(student);
    }

    @Transactional(readOnly = true)
    public Resource getEnrollmentPhoto(String studentId) {
        SecurityUtils.assertStudentOwnsResource(studentId);
        Student student = studentRepository.findByStudentId(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found with ID: " + studentId));
        if (student.getEnrollmentPhotoPath() == null || student.getEnrollmentPhotoPath().isBlank()) {
            throw new ResourceNotFoundException("No enrollment photo uploaded for student: " + studentId);
        }
        File file = new File(student.getEnrollmentPhotoPath());
        if (!file.exists()) {
            throw new ResourceNotFoundException("Enrollment photo file missing on disk for student: " + studentId);
        }
        return new FileSystemResource(file);
    }

    @Transactional(readOnly = true)
    public StudentResponse getStudent(String studentId) {
        SecurityUtils.assertStudentOwnsResource(studentId);
        Student student = studentRepository.findByStudentId(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found with ID: " + studentId));
        return mapToResponse(student);
    }

    @Transactional(readOnly = true)
    public List<StudentResponse> getAllStudents(String query) {
        List<Student> students = studentRepository.findAll();
        if (query != null && !query.isBlank()) {
            String q = query.trim().toLowerCase(Locale.ROOT);
            students = students.stream()
                    .filter(s -> s.getStudentId().toLowerCase(Locale.ROOT).contains(q)
                            || s.getName().toLowerCase(Locale.ROOT).contains(q)
                            || (s.getEmail() != null && s.getEmail().toLowerCase(Locale.ROOT).contains(q))
                            || (s.getDepartment() != null && s.getDepartment().toLowerCase(Locale.ROOT).contains(q)))
                    .toList();
        }
        return students.stream()
                .map(this::mapToResponse)
                .toList();
    }

    public StudentResponse mapToResponse(Student student) {
        boolean hasPhoto = student.getEnrollmentPhotoPath() != null && !student.getEnrollmentPhotoPath().isBlank();
        return new StudentResponse(
                student.getStudentId(),
                student.getName(),
                student.getEmail(),
                student.getDepartment(),
                student.isActive(),
                hasPhoto,
                student.getCreatedAt()
        );
    }

    private static String trimOrNull(String val) {
        if (val == null) return null;
        String trimmed = val.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
