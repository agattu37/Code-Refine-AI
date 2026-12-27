from fastapi import FastAPI, HTTPException

from app.schemas import RefactorRequest, RefactorResponse
from app.services.llm import llm_client


# Initialize the FastAPI application
app = FastAPI(
    title="CodeRefine AI",
    description="AI-powered code refactoring API using Google Gemini",
    version="1.0.0",
)


# Root endpoint
@app.get("/")
async def root():
    return {
        "status": "active",
        "service": "CodeRefine AI"
    }


# Health check for deployment monitoring
@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "CodeRefine AI"
    }


# Refactor user-selected source code
@app.post("/refactor", response_model=RefactorResponse)
async def refactor_code(payload: RefactorRequest):
    """Process a refactoring request and return the modified code."""

    # Reject empty or whitespace-only code
    if not payload.code.strip():
        raise HTTPException(
            status_code=400,
            detail="Code cannot be empty"
        )

    try:
        # Use the default instruction if none is provided
        instruction = (
            payload.instruction or "Refactor this code."
        )

        # Send the source code to Gemini
        ai_response = await llm_client.analyze_code(
            code=payload.code,
            instruction=instruction
        )

        # Return the original code, refactored code and explanation
        return RefactorResponse(
            original_code=payload.code,
            refactored_code=ai_response.code,
            explanation=ai_response.explanation
        )

    except RuntimeError as exc:
        # Handle Gemini API and response validation failures
        raise HTTPException(
            status_code=502,
            detail="Unable to generate refactored code"
        ) from exc

    except Exception as exc:
        # Prevent internal error details from reaching the client
        raise HTTPException(
            status_code=500,
            detail="An unexpected server error occurred"
        ) from exc
