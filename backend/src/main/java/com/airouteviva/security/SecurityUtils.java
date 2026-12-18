package com.airouteviva.security;

import com.airouteviva.entity.enums.Role;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Optional;

public final class SecurityUtils {

    private SecurityUtils() {
    }

    public static Optional<AuthenticatedUser> getCurrentUser() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) {
            return Optional.empty();
        }
        Object principal = auth.getPrincipal();
        if (principal instanceof AuthenticatedUser user) {
            return Optional.of(user);
        }
        return Optional.empty();
    }

    public static AuthenticatedUser requireCurrentUser() {
        return getCurrentUser()
                .orElseThrow(() -> new AccessDeniedException("Authentication required"));
    }

    public static boolean isStudentSession() {
        return getCurrentUser()
                .map(u -> u.getRole() == Role.STUDENT)
                .orElse(false);
    }

    /**
     * When the current security context belongs to a STUDENT, verifies that the
     * requested resource belongs to that student.
     */
    public static void assertStudentOwnsResource(String resourceStudentId) {
        Optional<AuthenticatedUser> current = getCurrentUser();
        if (current.isEmpty()) {
            return;
        }
        AuthenticatedUser user = current.get();
        if (user.getRole() == Role.STUDENT) {
            if (user.getStudentId() == null || !user.getStudentId().equals(resourceStudentId)) {
                throw new AccessDeniedException("Students can only access their own records and sessions");
            }
        }
    }
}
