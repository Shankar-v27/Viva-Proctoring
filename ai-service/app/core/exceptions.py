from __future__ import annotations


class AIServiceError(Exception):
    """Base exception for AI service failures."""

    def __init__(self, status_code: int, error_code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.message = message


class InvalidRequestError(AIServiceError):
    def __init__(self, message: str) -> None:
        super().__init__(400, "INVALID_REQUEST", message)


class FileTooLargeError(AIServiceError):
    def __init__(self, message: str) -> None:
        super().__init__(413, "FILE_TOO_LARGE", message)


class UnsupportedMediaError(AIServiceError):
    def __init__(self, message: str) -> None:
        super().__init__(400, "UNSUPPORTED_MEDIA", message)


class ModelUnavailableError(AIServiceError):
    def __init__(self, message: str) -> None:
        super().__init__(503, "MODEL_UNAVAILABLE", message)


class ProcessingError(AIServiceError):
    def __init__(self, message: str) -> None:
        super().__init__(500, "PROCESSING_ERROR", message)
