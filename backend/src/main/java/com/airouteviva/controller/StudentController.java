package com.airouteviva.controller;

import com.airouteviva.dto.request.CreateStudentRequest;
import com.airouteviva.dto.request.UpdateStudentRequest;
import com.airouteviva.dto.response.StudentResponse;
import com.airouteviva.service.StudentService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/students")
@Tag(name = "Student Management", description = "Candidate registration, bulk CSV import, enrollment photo, and retrieval APIs")
@CrossOrigin(origins = "*")
public class StudentController {

    private final StudentService studentService;

    public StudentController(StudentService studentService) {
        this.studentService = studentService;
    }

    @PostMapping
    @Operation(summary = "Register candidate student", description = "Creates a new student record and provisions student portal credentials")
    public ResponseEntity<StudentResponse> createStudent(@Valid @RequestBody CreateStudentRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(studentService.createStudent(request));
    }

    @PostMapping(value = "/bulk", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Bulk register students from CSV", description = "Imports studentId,name,email,department,password rows from CSV")
    public ResponseEntity<Map<String, Object>> bulkCreateStudents(@RequestPart("file") MultipartFile file) {
        return ResponseEntity.status(HttpStatus.CREATED).body(studentService.bulkCreateFromCsv(file));
    }

    @PatchMapping("/{studentId}")
    @Operation(summary = "Update student profile or active status", description = "Updates student name, email, department, or active status")
    public ResponseEntity<StudentResponse> updateStudent(
            @PathVariable String studentId,
            @Valid @RequestBody UpdateStudentRequest request
    ) {
        return ResponseEntity.ok(studentService.updateStudent(studentId, request));
    }

    @PostMapping(value = "/{studentId}/photo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Upload enrollment photograph", description = "Stores a student's enrollment photo locally for identity verification")
    public ResponseEntity<StudentResponse> uploadEnrollmentPhoto(
            @PathVariable String studentId,
            @RequestPart("photo") MultipartFile photo
    ) {
        return ResponseEntity.ok(studentService.uploadEnrollmentPhoto(studentId, photo));
    }

    @GetMapping("/{studentId}/photo")
    @Operation(summary = "Get student enrollment photograph", description = "Serves the stored enrollment photo for authorized management or owning student")
    public ResponseEntity<Resource> getEnrollmentPhoto(@PathVariable String studentId) {
        Resource resource = studentService.getEnrollmentPhoto(studentId);
        String name = resource.getFilename() != null ? resource.getFilename().toLowerCase() : "";
        MediaType mediaType = name.endsWith(".png")
                ? MediaType.IMAGE_PNG
                : (name.endsWith(".webp") ? MediaType.parseMediaType("image/webp") : MediaType.IMAGE_JPEG);
        return ResponseEntity.ok().contentType(mediaType).body(resource);
    }

    @GetMapping("/{studentId}")
    @Operation(summary = "Get student details", description = "Retrieves student record by studentId")
    public ResponseEntity<StudentResponse> getStudent(@PathVariable String studentId) {
        return ResponseEntity.ok(studentService.getStudent(studentId));
    }

    @GetMapping
    @Operation(summary = "List all students", description = "Returns all registered students with optional search query")
    public ResponseEntity<List<StudentResponse>> getAllStudents(@RequestParam(value = "q", required = false) String query) {
        return ResponseEntity.ok(studentService.getAllStudents(query));
    }
}
