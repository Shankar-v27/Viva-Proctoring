package com.airouteviva.service;

import com.airouteviva.dto.request.CreateUserRequest;
import com.airouteviva.dto.request.LoginRequest;
import com.airouteviva.dto.response.AuthResponse;
import com.airouteviva.dto.response.UserProfileResponse;
import com.airouteviva.entity.Student;
import com.airouteviva.entity.User;
import com.airouteviva.entity.enums.Role;
import com.airouteviva.exception.DuplicateResourceException;
import com.airouteviva.exception.ResourceNotFoundException;
import com.airouteviva.repository.StudentRepository;
import com.airouteviva.repository.UserRepository;
import com.airouteviva.security.AuthenticatedUser;
import com.airouteviva.security.JwtService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final UserRepository userRepository;
    private final StudentRepository studentRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final String defaultStudentPassword;

    public AuthService(
            UserRepository userRepository,
            StudentRepository studentRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            @Value("${app.security.seed.student-default-password:Student@123}") String defaultStudentPassword
    ) {
        this.userRepository = userRepository;
        this.studentRepository = studentRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.defaultStudentPassword = defaultStudentPassword;
    }

    @Transactional(readOnly = true)
    public AuthResponse loginManagement(LoginRequest request) {
        User user = authenticateCredentials(request.getUsername(), request.getPassword());
        if (user.getRole() != Role.ADMIN && user.getRole() != Role.TEACHER) {
            throw new AccessDeniedException("Student accounts cannot sign in to the Management Portal");
        }
        return buildAuthResponse(user);
    }

    @Transactional(readOnly = true)
    public AuthResponse loginStudent(LoginRequest request) {
        User user = authenticateCredentials(request.getUsername(), request.getPassword());
        if (user.getRole() != Role.STUDENT) {
            throw new AccessDeniedException("Management accounts must use the Management Portal login");
        }
        if (user.getStudentId() != null) {
            Optional<Student> student = studentRepository.findByStudentId(user.getStudentId());
            if (student.isPresent() && !student.get().isActive()) {
                throw new AccessDeniedException("Student account is deactivated. Contact management.");
            }
        }
        return buildAuthResponse(user);
    }

    @Transactional(readOnly = true)
    public UserProfileResponse getCurrentProfile(AuthenticatedUser principal) {
        User user = userRepository.findByUserId(principal.getUserId())
                .orElseThrow(() -> new ResourceNotFoundException("Authenticated user no longer exists"));
        return mapToProfile(user);
    }

    @Transactional
    public UserProfileResponse createManagementUser(CreateUserRequest request) {
        if (request.getRole() == Role.STUDENT) {
            throw new IllegalArgumentException("Use student registration to create student accounts");
        }
        String username = request.getUsername().trim();
        if (userRepository.existsByUsernameIgnoreCase(username)) {
            throw new DuplicateResourceException("Username already exists: " + username);
        }
        User user = new User(
                "USR-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(),
                username,
                request.getEmail(),
                request.getFullName().trim(),
                passwordEncoder.encode(request.getPassword()),
                request.getRole(),
                null
        );
        user = userRepository.save(user);
        log.info("Created management user: username={}, role={}", user.getUsername(), user.getRole());
        return mapToProfile(user);
    }

    @Transactional(readOnly = true)
    public List<UserProfileResponse> listAllUsers() {
        return userRepository.findAll().stream()
                .map(this::mapToProfile)
                .toList();
    }

    @Transactional
    public UserProfileResponse updateUserStatus(String userId, boolean active) {
        User user = userRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + userId));
        user.setActive(active);
        user = userRepository.save(user);
        return mapToProfile(user);
    }

    @Transactional
    public User provisionStudentUserIfAbsent(Student student, String rawPassword) {
        Optional<User> existing = userRepository.findByStudentId(student.getStudentId());
        if (existing.isPresent()) {
            User u = existing.get();
            u.setFullName(student.getName());
            u.setEmail(student.getEmail());
            u.setActive(student.isActive());
            if (rawPassword != null && !rawPassword.isBlank()) {
                u.setPasswordHash(passwordEncoder.encode(rawPassword));
            }
            return userRepository.save(u);
        }

        String username = student.getStudentId();
        if (userRepository.existsByUsernameIgnoreCase(username)) {
            username = "stu_" + student.getStudentId().toLowerCase();
        }
        String effectivePassword = (rawPassword != null && !rawPassword.isBlank())
                ? rawPassword
                : defaultStudentPassword;

        User user = new User(
                "USR-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(),
                username,
                student.getEmail(),
                student.getName(),
                passwordEncoder.encode(effectivePassword),
                Role.STUDENT,
                student.getStudentId()
        );
        user.setActive(student.isActive());
        return userRepository.save(user);
    }

    private User authenticateCredentials(String identifier, String rawPassword) {
        String trimmed = identifier == null ? "" : identifier.trim();
        User user = userRepository.findByUsernameIgnoreCase(trimmed)
                .or(() -> userRepository.findByStudentId(trimmed))
                .or(() -> userRepository.findByEmailIgnoreCase(trimmed))
                .orElseThrow(() -> new BadCredentialsException("Invalid username or password"));

        if (!passwordEncoder.matches(rawPassword, user.getPasswordHash())) {
            throw new BadCredentialsException("Invalid username or password");
        }
        if (!user.isActive()) {
            throw new AccessDeniedException("User account is deactivated");
        }
        return user;
    }

    private AuthResponse buildAuthResponse(User user) {
        String token = jwtService.generateToken(user);
        Instant expiresAt = jwtService.extractExpiration(token);
        return new AuthResponse(token, expiresAt, mapToProfile(user));
    }

    public UserProfileResponse mapToProfile(User user) {
        return new UserProfileResponse(
                user.getUserId(),
                user.getUsername(),
                user.getEmail(),
                user.getFullName(),
                user.getRole(),
                user.getStudentId(),
                user.isActive(),
                user.getCreatedAt()
        );
    }
}
