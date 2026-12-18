package com.airouteviva.repository;

import com.airouteviva.entity.User;
import com.airouteviva.entity.enums.Role;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByUserId(String userId);
    Optional<User> findByUsernameIgnoreCase(String username);
    Optional<User> findByEmailIgnoreCase(String email);
    Optional<User> findByStudentId(String studentId);
    boolean existsByUsernameIgnoreCase(String username);
    boolean existsByStudentId(String studentId);
    List<User> findByRoleOrderByCreatedAtDesc(Role role);
}
