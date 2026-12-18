package com.airouteviva.controller;

import com.airouteviva.dto.request.CreateUserRequest;
import com.airouteviva.dto.response.UserProfileResponse;
import com.airouteviva.service.AuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/admin/users")
@Tag(name = "Admin User Management", description = "Administrator-only management user administration")
@CrossOrigin(origins = "*")
@PreAuthorize("hasRole('ADMIN')")
public class AdminUserController {

    private final AuthService authService;

    public AdminUserController(AuthService authService) {
        this.authService = authService;
    }

    @GetMapping
    @Operation(summary = "List all user accounts", description = "Admin-only listing of management and student user accounts")
    public ResponseEntity<List<UserProfileResponse>> listUsers() {
        return ResponseEntity.ok(authService.listAllUsers());
    }

    @PostMapping
    @Operation(summary = "Create management user", description = "Admin-only creation of ADMIN or TEACHER accounts")
    public ResponseEntity<UserProfileResponse> createUser(@Valid @RequestBody CreateUserRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(authService.createManagementUser(request));
    }

    @PatchMapping("/{userId}/status")
    @Operation(summary = "Activate or deactivate user account", description = "Admin-only account status toggle")
    public ResponseEntity<UserProfileResponse> updateStatus(
            @PathVariable String userId,
            @RequestBody Map<String, Boolean> body
    ) {
        boolean active = Boolean.TRUE.equals(body.get("active"));
        return ResponseEntity.ok(authService.updateUserStatus(userId, active));
    }
}
