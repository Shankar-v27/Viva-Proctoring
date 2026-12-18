package com.airouteviva.config;

import com.airouteviva.entity.Student;
import com.airouteviva.entity.User;
import com.airouteviva.entity.enums.Role;
import com.airouteviva.repository.StudentRepository;
import com.airouteviva.repository.UserRepository;
import com.airouteviva.service.AuthService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class DataInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DataInitializer.class);

    private final UserRepository userRepository;
    private final StudentRepository studentRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuthService authService;
    private final boolean seedEnabled;
    private final String adminPassword;
    private final String teacherPassword;
    private final String studentPassword;

    public DataInitializer(
            UserRepository userRepository,
            StudentRepository studentRepository,
            PasswordEncoder passwordEncoder,
            AuthService authService,
            @Value("${app.security.seed.enabled:true}") boolean seedEnabled,
            @Value("${app.security.seed.admin-password:Admin@123}") String adminPassword,
            @Value("${app.security.seed.teacher-password:Teacher@123}") String teacherPassword,
            @Value("${app.security.seed.student-default-password:Student@123}") String studentPassword
    ) {
        this.userRepository = userRepository;
        this.studentRepository = studentRepository;
        this.passwordEncoder = passwordEncoder;
        this.authService = authService;
        this.seedEnabled = seedEnabled;
        this.adminPassword = adminPassword;
        this.teacherPassword = teacherPassword;
        this.studentPassword = studentPassword;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!seedEnabled) {
            return;
        }

        if (!userRepository.existsByUsernameIgnoreCase("admin")) {
            userRepository.save(new User(
                    "USR-ADMIN-01",
                    "admin",
                    "admin@airouteviva.local",
                    "Lab Administrator",
                    passwordEncoder.encode(adminPassword),
                    Role.ADMIN,
                    null
            ));
            log.info("Seeded default ADMIN user (username=admin)");
        }

        if (!userRepository.existsByUsernameIgnoreCase("teacher")) {
            userRepository.save(new User(
                    "USR-TEACHER-01",
                    "teacher",
                    "teacher@airouteviva.local",
                    "Faculty Examiner",
                    passwordEncoder.encode(teacherPassword),
                    Role.TEACHER,
                    null
            ));
            log.info("Seeded default TEACHER user (username=teacher)");
        }

        if (!studentRepository.existsByStudentId("STU-101")) {
            Student demoStudent = new Student("STU-101", "Aarav Sharma");
            demoStudent.setEmail("aarav.sharma@college.edu");
            demoStudent.setDepartment("Computer Science");
            demoStudent.setActive(true);
            demoStudent = studentRepository.save(demoStudent);
            authService.provisionStudentUserIfAbsent(demoStudent, studentPassword);
            log.info("Seeded default STUDENT account (studentId=STU-101)");
        } else {
            studentRepository.findByStudentId("STU-101")
                    .ifPresent(s -> {
                        if (!userRepository.existsByStudentId(s.getStudentId())) {
                            authService.provisionStudentUserIfAbsent(s, studentPassword);
                        }
                    });
        }
    }
}
