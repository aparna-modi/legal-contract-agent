import json
import logging
import os
import threading
import time
from typing import Optional, Type, TypeVar

import httpx
from dotenv import load_dotenv
from pydantic import BaseModel

load_dotenv()
logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

# Current, low-latency Gemini models verified live against google-genai v1.
# gemini-3.1-flash-lite (primary) -> gemini-3.6-flash (2.3s full Flash backup) -> gemini-3.5-flash-lite.
FAST_GEMINI_MODELS = (
    "gemini-3.1-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
)
BALANCED_GEMINI_MODELS = (
    "gemini-3.1-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
)
STRONG_GEMINI_MODELS = (
    "gemini-3.1-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
)
MODEL_TRANSIENT_COOLDOWN_SECONDS = 60.0
MODEL_QUOTA_COOLDOWN_SECONDS = 90.0
MODEL_NOT_FOUND_COOLDOWN_SECONDS = 300.0


class LLMClient:
    """Wrapper around Gemini (google-genai) and OpenAI with per-model cooldowns, thinking control, and bounded latency."""

    def __init__(self) -> None:
        self._disabled_gemini_keys: set[str] = set()
        self._disabled_openai_keys: set[str] = set()
        self._model_cooldowns: dict[str, float] = {}
        self._clients: dict[str, object] = {}
        self._lock = threading.Lock()
        self._openai_client = httpx.Client(
            timeout=30.0,
            limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
        )
        self._last_used_model: Optional[str] = None

    def _get_gemini_key(self) -> Optional[str]:
        key = (os.environ.get("GEMINI_API_KEY") or "").strip()
        if not key or key == "your_gemini_api_key_here" or key in self._disabled_gemini_keys:
            return None
        return key

    def _get_openai_key(self) -> Optional[str]:
        key = (os.environ.get("OPENAI_API_KEY") or "").strip()
        if not key or key == "your_openai_api_key_here" or key in self._disabled_openai_keys:
            return None
        return key

    def is_llm_available(self) -> bool:
        return bool(self._get_gemini_key() or self._get_openai_key())

    def _get_genai_client(self, api_key: str, timeout_seconds: float = 28.0):
        # Gemini API enforces >= 10s server deadlines; bucket cleanly so congested models fail over fast
        # (12s for short/medium calls, 24s for analysis/strategy, 50s for long contract drafts/rewrites).
        if timeout_seconds <= 15.0:
            bucket_ms = 12_000
        elif timeout_seconds <= 30.0:
            bucket_ms = 24_000
        elif timeout_seconds <= 42.0:
            bucket_ms = 36_000
        else:
            bucket_ms = 50_000
        cache_key = f"{api_key}:{bucket_ms}"
        with self._lock:
            if cache_key not in self._clients:
                from google import genai
                from google.genai import types

                self._clients[cache_key] = genai.Client(
                    api_key=api_key,
                    http_options=types.HttpOptions(timeout=bucket_ms),
                )
            return self._clients[cache_key]

    @staticmethod
    def _build_generate_config(
        *,
        types_mod,
        model: str,
        tier: str,
        max_output_tokens: int,
        system_instruction: Optional[str],
        response_schema: Optional[Type[BaseModel]],
    ):
        is_gemini_4 = model.startswith("gemini-4")
        is_modern_35_or_4 = is_gemini_4 or model.startswith(("gemini-3.5", "gemini-3.6", "gemini-3.7", "gemini-3.8"))
        # Gemini 4 requires >= 32,768 max_output_tokens and rejects thinking_level="minimal".
        effective_max_tokens = max(max_output_tokens, 32768) if is_gemini_4 else max_output_tokens
        thinking_level = "minimal" if (tier == "fast" and not is_gemini_4) else "low"

        cfg_kwargs: dict = {
            "max_output_tokens": effective_max_tokens,
        }
        if not is_modern_35_or_4:
            cfg_kwargs["temperature"] = 0.15
        if hasattr(types_mod, "ThinkingConfig"):
            cfg_kwargs["thinking_config"] = types_mod.ThinkingConfig(thinking_level=thinking_level)
        if system_instruction:
            cfg_kwargs["system_instruction"] = system_instruction
        if response_schema is not None:
            cfg_kwargs["response_mime_type"] = "application/json"
            cfg_kwargs["response_schema"] = response_schema
        return types_mod.GenerateContentConfig(**cfg_kwargs)

    def _model_candidates(self, tier: str = "balanced") -> tuple[str, ...]:
        override = os.environ.get("GEMINI_LLM_MODEL", "").strip()
        if tier == "strong":
            ordered = STRONG_GEMINI_MODELS
        elif tier == "fast":
            ordered = FAST_GEMINI_MODELS
        else:
            ordered = BALANCED_GEMINI_MODELS

        if override:
            return (override, *(m for m in ordered if m != override))
        return ordered

    def get_active_provider(self) -> str:
        if self._get_gemini_key():
            active = self._last_used_model or self._model_candidates()[0]
            return f"gemini ({active})"
        if self._get_openai_key():
            return "openai (gpt-4o-mini)"
        return "local-extractive"

    def generate_text(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        max_output_tokens: int = 1200,
        timeout: float = 20.0,
        tier: str = "balanced",
    ) -> Optional[str]:
        gemini_key = self._get_gemini_key()
        if gemini_key:
            text = self._call_gemini(
                gemini_key, prompt, system_instruction, max_output_tokens, None, timeout, tier
            )
            if text:
                return text

        openai_key = self._get_openai_key()
        if openai_key:
            return self._call_openai(
                openai_key, prompt, system_instruction, max_output_tokens, False, timeout
            )
        return None

    def generate_structured(
        self,
        prompt: str,
        schema: Type[T],
        system_instruction: Optional[str] = None,
        max_output_tokens: int = 1800,
        timeout: float = 28.0,
        tier: str = "balanced",
    ) -> Optional[T]:
        gemini_key = self._get_gemini_key()
        if gemini_key:
            parsed = self._call_gemini_structured(
                gemini_key, prompt, system_instruction, max_output_tokens, schema, timeout, tier
            )
            if parsed is not None:
                return parsed

        openai_key = self._get_openai_key()
        if openai_key:
            schema_prompt = (
                f"{prompt}\n\nRespond ONLY with valid JSON matching this schema:\n"
                f"{json.dumps(schema.model_json_schema())}"
            )
            raw = self._call_openai(
                openai_key, schema_prompt, system_instruction, max_output_tokens, True, timeout
            )
            if raw:
                return self._parse_schema(raw, schema)
        return None

    def ocr_pdf_bytes(self, pdf_bytes: bytes, timeout: float = 35.0) -> Optional[list[str]]:
        gemini_key = self._get_gemini_key()
        if not gemini_key or not pdf_bytes:
            return None
        try:
            from google.genai import types

            client = self._get_genai_client(gemini_key, timeout_seconds=timeout)
            prompt = (
                "Transcribe all readable legal text from this scanned PDF contract accurately. "
                "Preserve section headings, numbering, and clauses. "
                "Separate each page with a line containing exactly '---PAGE_BREAK---'. "
                "Output only the transcribed contract text without commentary."
            )
            pdf_part = types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf")
            for model in self._model_candidates("fast"):
                if self._model_cooldowns.get(model, 0.0) > time.monotonic():
                    continue
                try:
                    ocr_cfg = (
                        types.GenerateContentConfig(thinking_config=types.ThinkingConfig(thinking_level="minimal"))
                        if (hasattr(types, "ThinkingConfig") and not model.startswith("gemini-4"))
                        else None
                    )
                    resp = client.models.generate_content(
                        model=model,
                        contents=[pdf_part, prompt],
                        **({"config": ocr_cfg} if ocr_cfg else {}),
                    )
                    text = getattr(resp, "text", None)
                    if text and text.strip():
                        pages = [p.strip() for p in text.split("---PAGE_BREAK---") if p.strip()]
                        return pages or [text.strip()]
                except Exception as exc:
                    msg = str(exc).lower()
                    logger.warning("Gemini OCR failed on model=%s: %s", model, type(exc).__name__)
                    if any(k in msg for k in ("api key", "401", "403")):
                        self._disabled_gemini_keys.add(gemini_key)
                        return None
                    if any(k in msg for k in ("not found", "404", "invalid_argument", "400")):
                        self._model_cooldowns[model] = time.monotonic() + MODEL_NOT_FOUND_COOLDOWN_SECONDS
                    elif any(k in msg for k in ("503", "504", "429", "quota", "timeout", "timed out", "deadline_exceeded", "unavailable")):
                        self._model_cooldowns[model] = time.monotonic() + MODEL_TRANSIENT_COOLDOWN_SECONDS
        except Exception as exc:
            logger.warning("Gemini OCR aborted: %s", type(exc).__name__)
            return None
        return None

    def _call_gemini_structured(
        self,
        api_key: str,
        prompt: str,
        system_instruction: Optional[str],
        max_output_tokens: int,
        schema: Type[T],
        timeout: float,
        tier: str = "balanced",
    ) -> Optional[T]:
        try:
            from google.genai import types
        except Exception:
            return None

        deadline = time.monotonic() + timeout
        candidates = self._model_candidates(tier)
        now_start = time.monotonic()
        active_candidates = [m for m in candidates if self._model_cooldowns.get(m, 0.0) <= now_start]
        if not active_candidates and candidates:
            # Never starve completely during brief dual-503 spikes: probe the model whose cooldown expires soonest.
            soonest = min(candidates, key=lambda m: self._model_cooldowns.get(m, 0.0))
            if self._model_cooldowns.get(soonest, 0.0) - now_start <= MODEL_QUOTA_COOLDOWN_SECONDS:
                active_candidates = [soonest]
        for idx, model in enumerate(active_candidates):
            now = time.monotonic()
            if deadline - now < 1.5:
                break

            has_fallback_model = idx + 1 < len(active_candidates)
            # Fail over quickly (12s) on short/medium structured calls when a healthy sibling model is ready,
            # so a single model's high-demand 503 stall never delays the user by 25-35 seconds.
            if has_fallback_model and max_output_tokens <= 4500:
                attempt_timeout = min(timeout, 12.0 if max_output_tokens <= 2800 else 18.0)
            else:
                attempt_timeout = timeout
            call_client = self._get_genai_client(api_key, timeout_seconds=attempt_timeout)
            gen_config = self._build_generate_config(
                types_mod=types,
                model=model,
                tier=tier,
                max_output_tokens=max_output_tokens,
                system_instruction=system_instruction,
                response_schema=schema,
            )

            for attempt in range(2):
                try:
                    resp = call_client.models.generate_content(
                        model=model,
                        contents=prompt,
                        config=gen_config,
                    )
                    output = getattr(resp, "text", None)
                    if output and output.strip():
                        parsed = self._parse_schema(output.strip(), schema)
                        if parsed is not None:
                            self._last_used_model = model
                            return parsed
                        logger.warning(
                            "Gemini structured parse failed model=%s attempt=%d chars=%d",
                            model, attempt + 1, len(output),
                        )
                    break
                except Exception as exc:
                    msg = str(exc).lower()
                    logger.warning(
                        "Gemini structured call failed model=%s attempt=%d: %s (%s)",
                        model, attempt + 1, type(exc).__name__, str(exc)[:140],
                    )
                    if any(k in msg for k in ("api key", "401", "403", "permission")):
                        self._disabled_gemini_keys.add(api_key)
                        return None
                    is_quota = any(k in msg for k in ("429", "quota", "resource_exhausted"))
                    is_transient = any(
                        k in msg for k in ("503", "504", "timeout", "timed out", "deadline_exceeded", "unavailable")
                    )
                    if (
                        is_transient
                        and not is_quota
                        and not has_fallback_model
                        and attempt == 0
                        and (deadline - time.monotonic()) > 4.0
                    ):
                        time.sleep(0.5)
                        continue
                    if any(k in msg for k in ("not found", "404", "invalid_argument", "400")):
                        self._model_cooldowns[model] = time.monotonic() + MODEL_NOT_FOUND_COOLDOWN_SECONDS
                    elif is_quota:
                        self._model_cooldowns[model] = time.monotonic() + MODEL_QUOTA_COOLDOWN_SECONDS
                    elif is_transient:
                        self._model_cooldowns[model] = time.monotonic() + MODEL_TRANSIENT_COOLDOWN_SECONDS
                    break
        return None

    def _call_gemini(
        self,
        api_key: str,
        prompt: str,
        system_instruction: Optional[str],
        max_output_tokens: int,
        response_schema: Optional[Type[BaseModel]],
        timeout: float,
        tier: str = "balanced",
    ) -> Optional[str]:
        try:
            from google.genai import types

            client = self._get_genai_client(api_key, timeout_seconds=timeout)
        except Exception:
            return None

        deadline = time.monotonic() + timeout
        candidates = self._model_candidates(tier)
        now_start = time.monotonic()
        active_candidates = [m for m in candidates if self._model_cooldowns.get(m, 0.0) <= now_start]
        if not active_candidates and candidates:
            # Never starve completely during brief dual-503 spikes: probe the model whose cooldown expires soonest.
            soonest = min(candidates, key=lambda m: self._model_cooldowns.get(m, 0.0))
            if self._model_cooldowns.get(soonest, 0.0) - now_start <= MODEL_QUOTA_COOLDOWN_SECONDS:
                active_candidates = [soonest]
        for idx, model in enumerate(active_candidates):
            now = time.monotonic()
            if deadline - now < 1.5:
                break

            has_fallback_model = idx + 1 < len(active_candidates)
            gen_config = self._build_generate_config(
                types_mod=types,
                model=model,
                tier=tier,
                max_output_tokens=max_output_tokens,
                system_instruction=system_instruction,
                response_schema=response_schema,
            )

            for attempt in range(2):
                try:
                    resp = client.models.generate_content(
                        model=model,
                        contents=prompt,
                        config=gen_config,
                    )
                    output = getattr(resp, "text", None)
                    if output and output.strip():
                        self._last_used_model = model
                        return output.strip()
                    break
                except Exception as exc:
                    msg = str(exc).lower()
                    logger.warning(
                        "Gemini call failed model=%s attempt=%d: %s (%s)",
                        model, attempt + 1, type(exc).__name__, str(exc)[:140],
                    )
                    if any(k in msg for k in ("api key", "401", "403", "permission")):
                        self._disabled_gemini_keys.add(api_key)
                        return None
                    is_quota = any(k in msg for k in ("429", "quota", "resource_exhausted"))
                    is_transient = any(
                        k in msg for k in ("503", "504", "timeout", "timed out", "deadline_exceeded", "unavailable")
                    )
                    if (
                        is_transient
                        and not is_quota
                        and not has_fallback_model
                        and attempt == 0
                        and (deadline - time.monotonic()) > 4.0
                    ):
                        time.sleep(0.5)
                        continue
                    if any(k in msg for k in ("not found", "404", "invalid_argument", "400")):
                        self._model_cooldowns[model] = time.monotonic() + MODEL_NOT_FOUND_COOLDOWN_SECONDS
                    elif is_quota:
                        self._model_cooldowns[model] = time.monotonic() + MODEL_QUOTA_COOLDOWN_SECONDS
                    elif is_transient:
                        self._model_cooldowns[model] = time.monotonic() + MODEL_TRANSIENT_COOLDOWN_SECONDS
                    break
        return None

    def _call_openai(
        self,
        api_key: str,
        prompt: str,
        system_instruction: Optional[str],
        max_output_tokens: int,
        json_mode: bool,
        timeout: float,
    ) -> Optional[str]:
        messages = (
            [{"role": "system", "content": system_instruction}] if system_instruction else []
        ) + [{"role": "user", "content": prompt}]
        payload: dict = {
            "model": "gpt-4o-mini",
            "messages": messages,
            "temperature": 0.1,
            "max_tokens": max_output_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        try:
            resp = self._openai_client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json=payload,
                timeout=timeout,
            )
            if resp.status_code == 200:
                return resp.json()["choices"][0]["message"]["content"].strip()
            if resp.status_code in (401, 403):
                self._disabled_openai_keys.add(api_key)
        except Exception:
            pass
        return None

    @staticmethod
    def _parse_schema(raw: str, schema: Type[T]) -> Optional[T]:
        text = raw.strip()
        if text.startswith("```"):
            lines = text.splitlines()
            if lines and lines[0].startswith("```"):
                lines = lines[1:]
            if lines and lines[-1].strip() == "```":
                lines = lines[:-1]
            text = "\n".join(lines).strip()
        try:
            return schema.model_validate_json(text)
        except Exception:
            start, end = text.find("{"), text.rfind("}")
            if start != -1 and end > start:
                try:
                    return schema.model_validate_json(text[start : end + 1])
                except Exception:
                    return None
        return None


llm_client = LLMClient()
