package com.airouteviva.repository;

import com.airouteviva.entity.CommunicationMetric;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface CommunicationMetricRepository extends JpaRepository<CommunicationMetric, Long> {
    Optional<CommunicationMetric> findBySessionId(String sessionId);
    void deleteBySessionId(String sessionId);
}
