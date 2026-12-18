package com.airouteviva.repository;

import com.airouteviva.entity.QuestionBankDocument;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface QuestionBankDocumentRepository extends JpaRepository<QuestionBankDocument, Long> {
    Optional<QuestionBankDocument> findByDocId(String docId);
    List<QuestionBankDocument> findAllByOrderByCreatedAtDesc();
}
