import os
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

# Use a temporary API key for testing
os.environ["GEMINI_API_KEY"] = "test-api-key"

from app.main import app
from app.services.llm import llm_client, RefactoredCode


# Create a test client for the FastAPI application
client = TestClient(app)


# Test the root endpoint
def test_root():
    response = client.get("/")

    assert response.status_code == 200
    assert response.json()["status"] == "active"


# Test the health check endpoint
def test_health():
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


# Test a successful refactoring request
def test_refactor_success():
    mock_result = RefactoredCode(
        code="x = 2",
        explanation="Simplified the arithmetic expression."
    )

    with patch.object(
        llm_client,
        "analyze_code",
        new_callable=AsyncMock,
        return_value=mock_result
    ):
        response = client.post(
            "/refactor",
            json={
                "code": "x = 1 + 1",
                "language": "python",
                "instruction": "Simplify this code."
            }
        )

    assert response.status_code == 200

    data = response.json()

    assert data["original_code"] == "x = 1 + 1"
    assert data["refactored_code"] == "x = 2"
    assert data["explanation"] == mock_result.explanation


# Test empty code submissions
def test_empty_code():
    response = client.post(
        "/refactor",
        json={"code": ""}
    )

    assert response.status_code == 400


# Test whitespace-only submissions
def test_whitespace_code():
    response = client.post(
        "/refactor",
        json={"code": "     "}
    )

    assert response.status_code == 400


# Test requests with missing required fields
def test_missing_code():
    response = client.post(
        "/refactor",
        json={"language": "python"}
    )

    assert response.status_code == 422


# Test the maximum input length
def test_code_length_limit():
    response = client.post(
        "/refactor",
        json={"code": "x" * 50001}
    )

    assert response.status_code == 422


# Test invalid programming language input
def test_invalid_language():
    response = client.post(
        "/refactor",
        json={
            "code": "print('Hello')",
            "language": "   "
        }
    )

    assert response.status_code == 422


# Simulate a Gemini service failure
def test_gemini_failure():
    with patch.object(
        llm_client,
        "analyze_code",
        new_callable=AsyncMock,
        side_effect=RuntimeError("Gemini service unavailable")
    ):
        response = client.post(
            "/refactor",
            json={"code": "x = 1 + 1"}
        )

    assert response.status_code == 502
    assert response.json()["detail"] == (
        "Unable to generate refactored code"
    )
