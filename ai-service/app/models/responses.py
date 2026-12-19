from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str = "UP"
    service: str
    version: str


class ServiceInfoResponse(BaseModel):
    service: str
    version: str
    device: str
    cpuGpuMode: str
    offlineMode: bool
    services: List[str]
    configuredModels: Dict[str, Any]
    modelLoadingStatus: Dict[str, Any]


class VisionAnalysisResponse(BaseModel):
    # Spring Boot VisionAnalysisResponse contract
    verified: bool = False
    faceCount: int = 0
    detectedObjects: List[str] = Field(default_factory=list)
    confidence: float = 0.0
    status: str

    # Detailed PS5 / prompt fields
    workloadType: str
    facesDetected: int = 0
    multipleFaces: bool = False
    facePresent: bool = False
    faceOccluded: bool = False
    lookingAway: bool = False
    occlusionReason: Optional[str] = None
    gazeDirection: Optional[str] = None
    headYawDeg: Optional[float] = None
    headPitchDeg: Optional[float] = None
    timestamp: str
    method: Optional[str] = None
    reason: Optional[str] = None
    detections: List[Dict[str, Any]] = Field(default_factory=list)

    # Runtime telemetry
    processingTimeMs: float
    model: str
    device: str
    memoryIntensive: bool = False


class SpeechSegment(BaseModel):
    id: int
    start: float
    end: float
    text: str
    avgLogprob: Optional[float] = None
    noSpeechProb: Optional[float] = None


class SpeechTranscriptionResponse(BaseModel):
    # Spring Boot SpeechTranscriptionResponse contract
    transcript: str
    confidence: float
    durationMs: int

    # Detailed PS5 / prompt fields
    text: str
    language: str
    segments: List[SpeechSegment] = Field(default_factory=list)
    pauseCount: Optional[int] = None
    longestPauseMs: Optional[int] = None
    activeSpeechMs: Optional[int] = None

    # Runtime telemetry
    processingTimeMs: float
    model: str
    device: str
    status: str
    memoryIntensive: bool = False


class AnswerEvaluationResponse(BaseModel):
    # Spring Boot AnswerEvaluationResponse contract
    semanticScore: float  # 0.0 - 100.0
    evaluation: Literal["CORRECT", "PARTIALLY_CORRECT", "INCORRECT"]
    feedback: str

    # Detailed transparent fields
    cosineSimilarity: float
    scoreBand: Literal["HIGH", "MEDIUM", "LOW"]
    keyConceptCoverage: List[str] = Field(default_factory=list)
    missingConcepts: List[str] = Field(default_factory=list)
    correctConcepts: List[str] = Field(default_factory=list)
    incorrectConcepts: List[str] = Field(default_factory=list)
    marksAwarded: Optional[float] = None
    maxMarks: Optional[float] = None
    explanation: Optional[str] = None
    evaluationSource: Optional[str] = None
    referenceUsed: Literal["REFERENCE_ANSWER", "QUESTION_CONTEXT"]
    disclaimer: str

    # Runtime telemetry
    processingTimeMs: float
    model: str
    device: str
    status: str
    memoryIntensive: bool = False


class CommunicationAnalysisResponse(BaseModel):
    speakingDurationMs: int
    wordCount: int
    wordsPerMinute: float
    fillerWordCount: int
    pauseCount: int
    fillerWordsMatched: Dict[str, int] = Field(default_factory=dict)
    configuredFillerWords: List[str] = Field(default_factory=list)
    speakingContinuity: Optional[Dict[str, Any]] = None
    grammarIndicators: Optional[Dict[str, Any]] = None
    measurementDisclaimer: Optional[str] = None

    # Runtime telemetry
    processingTimeMs: float
    model: str
    device: str
    status: str
    memoryIntensive: bool = False


class FollowUpResponse(BaseModel):
    question: str
    source: Literal["LOCAL_LLM", "RULE_BASED_FALLBACK"]
    orderNumber: int = 2
    questionType: str = "FOLLOW_UP"
    fallbackReason: Optional[str] = None

    # Runtime telemetry
    processingTimeMs: float
    model: str
    device: str
    status: str
    memoryIntensive: bool = False
