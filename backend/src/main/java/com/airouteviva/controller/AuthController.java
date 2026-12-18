package com.airouteviva.controller;

import com.airouteviva.dto.request.LoginRequest;
import com.airouteviva.dto.response.AuthResponse;
import com.airouteviva.dto.response.UserProfileResponse;
import com.airouteviva.security.AuthenticatedUser;
import com.airouteviva.service.AuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
@Tag(name = "Authentication", description = "Separate Management and Student authentication APIs")
@CrossOrigin(origins = "*")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/management/login")
    @Operation(summary = "Management portal login", description = "Authenticates ADMIN or TEACHER accounts and returns JWT")
    public ResponseEntity<AuthResponse> managementLogin(@Valid @RequestBody LoginRequest request) {
        return ResponseEntity.ok(authService.loginManagement(request));
    }

    @PostMapping("/student/login")
    @Operation(summary = "Student portal login", description = "Authenticates STUDENT accounts and returns JWT")
    public ResponseEntity<AuthResponse> studentLogin(@Valid @RequestBody LoginRequest request) {
        return ResponseEntity.ok(authService.loginStudent(request));
    }

    @GetMapping("/me")
    @Operation(summary = "Get current authenticated user", description = "Returns validated profile for the bearer JWT")
    public ResponseEntity<UserProfileResponse> me(@AuthenticationPrincipal AuthenticatedUser principal) {
        return ResponseEntity.ok(authService.getCurrentProfile(principal));
    }

    @PostMapping("/logout")
    @Operation(summary = "Logout", description = "Stateless logout acknowledgement")
    public ResponseEntity<Map<String, String>> logout() {
        return ResponseEntity.ok(Map.of("status", "LOGGED_OUT"));
    }
}
