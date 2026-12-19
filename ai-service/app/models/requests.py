from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, model_validator


WorkloadLiteral = Literal[
    "IDENTITY_VERIFICATION",
    "FACE_DETECTION",
    "MULTIPLE_FACE_DETECTION",
    "STUDENT_ABSENCE_DETECTION",
    "FACE_OCCLUSION_DETECTION",
    "HEAD_POSE_DETECTION",
    "OBJECT_DETECTION",
]


class VisionAnalysisRequest(BaseModel):
    workloadType: WorkloadLiteral = Field(default="FACE_DETECTION")
    imageBase64: Optional[str] = Field(default=None)
    candidateId: Optional[str] = Field(default=None)
    referenceImageBase64: Optional[str] = Field(default=None)
    executionPath: Optional[str] = Field(default=None)


class SpeechTranscriptionRequest(BaseModel):
    audioBase64: Optional[str] = Field(default=None)
    durationMs: Optional[int] = Field(default=None, ge=0)
    language: Optional[str] = Field(default="en")
    executionPath: Optional[str] = Field(default=None)


class AnswerEvaluationRequest(BaseModel):
    question: Optional[str] = Field(default=None)
    questionText: Optional[str] = Field(default=None)
    studentAnswer: str = Field(..., min_length=1)
    referenceAnswer: Optional[str] = Field(default=None)
    rubric: Optional[str] = Field(default=None)
    maxMarks: Optional[float] = Field(default=10.0, gt=0)
    complexity: Optional[str] = Field(default=None)
    executionPath: Optional[str] = Field(default=None)

    @model_validator(mode="after")
    def validate_question_and_answer(self) -> "AnswerEvaluationRequest":
        q = (self.question or self.questionText or "").strip()
        if not q:
            raise ValueError("Either 'question' or 'questionText' must be provided and non-empty")
        if not self.studentAnswer.strip():
            raise ValueError("'studentAnswer' must be non-empty")
        return self

    def resolved_question(self) -> str:
        return (self.question or self.questionText or "").strip()


class CommunicationAnalysisRequest(BaseModel):
    transcript: str = Field(..., min_length=1)
    speakingDurationMs: Optional[int] = Field(default=None, ge=0)
    durationMs: Optional[int] = Field(default=None, ge=0)
    segments: Optional[List[Dict[str, Any]]] = Field(default=None)
    pauseCount: Optional[int] = Field(default=None, ge=0)
    activeSpeechMs: Optional[int] = Field(default=None, ge=0)
    longestPauseMs: Optional[int] = Field(default=None, ge=0)
    fillerWords: Optional[List[str]] = Field(default=None)
    language: Optional[str] = Field(default="en")

    @model_validator(mode="after")
    def validate_transcript(self) -> "CommunicationAnalysisRequest":
        if not self.transcript.strip():
            raise ValueError("'transcript' must be non-empty")
        return self


class FollowUpRequest(BaseModel):
    question: Optional[str] = Field(default=None)
    questionText: Optional[str] = Field(default=None)
    studentAnswer: Optional[str] = Field(default=None)
    referenceAnswer: Optional[str] = Field(default=None)
    rubric: Optional[str] = Field(default=None)
    previousFollowUps: Optional[List[str]] = Field(default=None)
    maxFollowUps: Optional[int] = Field(default=None, ge=0)
    topic: Optional[str] = Field(default=None)
    orderNumber: Optional[int] = Field(default=2, ge=1)
    depth: Optional[str] = Field(default=None)
    workload: Optional[str] = Field(default=None)
    executionPath: Optional[str] = Field(default=None)

    @model_validator(mode="after")
    def validate_context(self) -> "FollowUpRequest":
        q = (self.question or self.questionText or "").strip()
        ans = (self.studentAnswer or "").strip()
        topic = (self.topic or "").strip()
        workload = (self.workload or "").strip()
        if not q and not ans and not topic and workload != "FOLLOW_UP_GENERATION":
            raise ValueError(
                "At least one of 'question', 'studentAnswer', or 'topic' must be provided"
            )
        return self

    def resolved_question(self) -> str:
        return (self.question or self.questionText or "").strip()
