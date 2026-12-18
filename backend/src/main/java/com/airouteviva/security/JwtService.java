package com.airouteviva.security;

import com.airouteviva.entity.User;
import com.airouteviva.entity.enums.Role;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Date;

@Service
public class JwtService {

    private final SecretKey signingKey;
    private final long expirationMs;

    public JwtService(
            @Value("${app.security.jwt.secret:ai-route-viva-local-dev-jwt-secret-key-change-in-production-32bytes}") String secret,
            @Value("${app.security.jwt.expiration-ms:28800000}") long expirationMs
    ) {
        this.signingKey = Keys.hmacShaKeyFor(deriveKeyBytes(secret));
        this.expirationMs = expirationMs;
    }

    public String generateToken(User user) {
        Instant now = Instant.now();
        Instant expiresAt = now.plusMillis(expirationMs);

        var builder = Jwts.builder()
                .subject(user.getUsername())
                .claim("userId", user.getUserId())
                .claim("role", user.getRole().name())
                .claim("fullName", user.getFullName())
                .issuedAt(Date.from(now))
                .expiration(Date.from(expiresAt));

        if (user.getEmail() != null) {
            builder.claim("email", user.getEmail());
        }
        if (user.getStudentId() != null) {
            builder.claim("studentId", user.getStudentId());
        }

        return builder.signWith(signingKey).compact();
    }

    public Instant extractExpiration(String token) {
        return parseClaims(token).getExpiration().toInstant();
    }

    public AuthenticatedUser parseAndValidate(String token) throws JwtException {
        Claims claims = parseClaims(token);
        String username = claims.getSubject();
        String userId = claims.get("userId", String.class);
        String roleStr = claims.get("role", String.class);
        String fullName = claims.get("fullName", String.class);
        String email = claims.get("email", String.class);
        String studentId = claims.get("studentId", String.class);

        if (username == null || userId == null || roleStr == null) {
            throw new JwtException("Missing required JWT claims");
        }

        Role role = Role.valueOf(roleStr);
        return new AuthenticatedUser(userId, username, fullName, email, role, studentId, true);
    }

    private Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(signingKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    private static byte[] deriveKeyBytes(String secret) {
        try {
            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            return sha256.digest(secret.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
