import hashlib
import json
import math
import os
import re
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.core.config import settings


@dataclass
class LLMResponse:
    content: str
    input_tokens: int
    output_tokens: int
    model_used: str
    provider_used: str


class LLMProviderAdapter(Protocol):
    async def chat_completion(
        self,
        messages: list[dict[str, str]],
        model: str,
        *,
        response_json: bool = False,
        temperature: float = 0.1,
        max_tokens: int = 1200,
    ) -> LLMResponse: ...


class EmbeddingProviderAdapter(Protocol):
    async def embed_texts(self, texts: list[str], model: str) -> list[list[float]]: ...


class OpenAICompatLLMAdapter:
    """Adapter supporting Groq, OpenAI, Azure OpenAI, OpenRouter, and Ollama/vLLM."""

    def __init__(self, *, provider_code: str, base_url: str, api_key: str) -> None:
        self.provider_code = provider_code
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key

    async def chat_completion(
        self,
        messages: list[dict[str, str]],
        model: str,
        *,
        response_json: bool = False,
        temperature: float = 0.1,
        max_tokens: int = 1200,
    ) -> LLMResponse:
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if response_json:
            payload["response_format"] = {"type": "json_object"}

        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{self.base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self.api_key}"},
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()

        usage = data.get("usage", {})
        content = data["choices"][0]["message"]["content"]
        return LLMResponse(
            content=content,
            input_tokens=int(usage.get("prompt_tokens", 0)),
            output_tokens=int(usage.get("completion_tokens", 0)),
            model_used=data.get("model", model),
            provider_used=self.provider_code,
        )


class LocalHeuristicLLMAdapter:
    """Deterministic zero-cost fallback adapter when no external LLM API key is configured."""

    def __init__(self, provider_code: str = "local_heuristic") -> None:
        self.provider_code = provider_code

    async def chat_completion(
        self,
        messages: list[dict[str, str]],
        model: str,
        *,
        response_json: bool = False,
        temperature: float = 0.1,
        max_tokens: int = 1200,
    ) -> LLMResponse:
        user_msg = "\n".join(m["content"] for m in messages if m["role"] == "user")
        in_toks = max(1, len(user_msg) // 4)

        if response_json and "extract" in user_msg.lower():
            val_match = re.search(r"(?:USD|\$|INR)\s?([0-9,]+(?:\.[0-9]+)?)", user_msg)
            val = float(val_match.group(1).replace(",", "")) if val_match else None
            law_match = re.search(r"governed by ([A-Za-z\s]+)", user_msg, re.IGNORECASE)
            law = law_match.group(1).strip().rstrip(".") if law_match else None
            out = json.dumps(
                {
                    "title": None,
                    "contract_value": val,
                    "governing_law": law,
                    "auto_renew": "auto-renew" in user_msg.lower()
                    or "automatically renew" in user_msg.lower(),
                    "key_obligations": ["Confidentiality compliance", "Timely payment"],
                    "risks": ["Verify liability cap and termination notice period."],
                }
            )
        elif response_json and "playbook" in user_msg.lower():
            out = json.dumps(
                {
                    "findings": [
                        {
                            "status": "warn",
                            "matched_excerpt": user_msg[:180],
                            "page_number": 1,
                            "suggested_rewrite": "Align liability cap with 12 months of fees paid.",
                        }
                    ]
                }
            )
        elif response_json:
            out = json.dumps(
                {
                    "summary": user_msg[:350],
                    "risks": [
                        {
                            "severity": "medium",
                            "description": "Review termination convenience clause.",
                        }
                    ],
                    "missing_clauses": ["Data Processing Addendum"]
                    if "dpa" not in user_msg.lower()
                    else [],
                }
            )
        else:
            # Grounded Q&A response quoting retrieved context
            lines = [ln.strip() for ln in user_msg.splitlines() if ln.strip()]
            evidence = lines[-1][:260] if lines else "No contract excerpt provided."
            out = f"Based on the contract context: {evidence}"

        return LLMResponse(
            content=out,
            input_tokens=in_toks,
            output_tokens=max(1, len(out) // 4),
            model_used=f"{model}-fallback",
            provider_used=self.provider_code,
        )


def deterministic_768_embedding(text: str) -> list[float]:
    """Generate a normalized 768-dimensional deterministic projection vector."""
    vec = [0.0] * 768
    tokens = re.findall(r"[a-z0-9]+", text.lower()) or ["empty"]
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:2], "big") % 768
        sign = 1.0 if (digest[2] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def get_llm_adapter(
    provider_code: str, api_key: str | None = None, base_url: str | None = None
) -> LLMProviderAdapter:
    resolved_key = api_key or (
        (settings.groq_api_key or os.getenv("GROQ_API_KEY")) if provider_code == "groq" else None
    )
    if provider_code == "groq" and resolved_key:
        return OpenAICompatLLMAdapter(
            provider_code="groq",
            base_url=base_url or "https://api.groq.com/openai/v1",
            api_key=resolved_key,
        )
    if provider_code == "openai_compat" and resolved_key and base_url:
        return OpenAICompatLLMAdapter(
            provider_code="openai_compat",
            base_url=base_url,
            api_key=resolved_key,
        )
    return LocalHeuristicLLMAdapter(provider_code=provider_code)
