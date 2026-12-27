import os

from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel, Field, ValidationError

# Load environment variables
load_dotenv()


# Define the expected response from Gemini
class RefactoredCode(BaseModel):
    code: str = Field(min_length=1)
    explanation: str = Field(min_length=1)


class GeminiService:
    def __init__(self):
        # Retrieve the API key from the environment
        api_key = os.getenv("GEMINI_API_KEY")

        if not api_key:
            raise ValueError("GEMINI_API_KEY is not configured")

        # Initialize the Gemini client
        self.client = genai.Client(api_key=api_key)
        self.model = os.getenv("GEMINI_MODEL", "gemini-3-flash-preview")

    async def analyze_code(
        self, code: str, instruction: str
    ) -> RefactoredCode:
        """Refactor source code and validate the model's response."""

        # Prevent empty code submissions
        if not code.strip():
            raise ValueError("Code cannot be empty")

        # Build the refactoring prompt
        prompt = f"""
You are a software engineer reviewing and refactoring source code.

Follow the user's refactoring instructions while preserving the
original functionality unless explicitly instructed otherwise.

Instructions:
{instruction}

Source code:
{code}

Return a JSON object containing:
- code: The complete refactored source code.
- explanation: A concise explanation of the changes.

Do not include Markdown formatting or code fences.
Do not add unrelated functionality.
"""

        try:
            # Send an asynchronous request to Gemini
            response = await self.client.aio.models.generate_content(
                model=self.model,
                contents=prompt,
                config={
                    # Enforce structured JSON output
                    "response_mime_type": "application/json",
                    "response_json_schema": RefactoredCode.model_json_schema(),
                    "temperature": 0.2,
                },
            )

            # Check for an empty response
            if not response.text:
                raise RuntimeError("Gemini returned an empty response")

            # Validate the JSON response using Pydantic
            result = RefactoredCode.model_validate_json(response.text)

            # Ensure the refactored code contains actual content
            if not result.code.strip():
                raise RuntimeError("Gemini returned empty code")

            return result

        except ValidationError as exc:
            # Handle responses that do not match the expected schema
            raise RuntimeError(
                "Gemini returned an invalid response format"
            ) from exc

        except RuntimeError:
            raise

        except Exception as exc:
            # Handle unexpected API errors
            raise RuntimeError(
                "Failed to generate refactored code"
            ) from exc


# Shared Gemini service instance
llm_client = GeminiService()
