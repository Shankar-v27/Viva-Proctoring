package com.airouteviva.repository;

import com.airouteviva.entity.QuestionBankItem;
import com.airouteviva.entity.enums.QuestionStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface QuestionBankItemRepository extends JpaRepository<QuestionBankItem, Long> {
    Optional<QuestionBankItem> findByQuestionId(String questionId);
    List<QuestionBankItem> findAllByOrderByCreatedAtDesc();
    List<QuestionBankItem> findByStatusOrderByCreatedAtDesc(QuestionStatus status);
    List<QuestionBankItem> findByQuestionIdIn(List<String> questionIds);
    List<QuestionBankItem> findBySourceDocumentIdOrderByCreatedAtAsc(String sourceDocumentId);
    List<QuestionBankItem> findBySourceDocumentIdAndStatusOrderByCreatedAtAsc(String sourceDocumentId, QuestionStatus status);
}
