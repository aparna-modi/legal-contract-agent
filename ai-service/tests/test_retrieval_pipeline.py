import shutil
import tempfile

import pytest

from services.retrieval_service import (
    GroundedAnswerSchema,
    LegalReranker,
    RetrievalService,
)
from services.vector_store import ChromaVectorStore


@pytest.fixture
def test_retrieval_service():
    temp_dir = tempfile.mkdtemp()
    store = ChromaVectorStore(persist_directory=temp_dir, collection_name="test_retrieval")
    service = RetrievalService(store=store)
    yield service
    shutil.rmtree(temp_dir, ignore_errors=True)


def test_legal_reranker():
    reranker = LegalReranker()
    candidates = [
        {
            "chunk_id": "c1",
            "text": "The party shall pay invoices within 15 calendar days from billing date.",
            "section": "Payment Terms",
            "clause_type": "payment",
            "page_number": 1,
            "similarity_score": 0.50,
        },
        {
            "chunk_id": "c2",
            "text": "In the event of a material breach, either party may terminate immediately.",
            "section": "Termination and Cancellation",
            "clause_type": "termination",
            "page_number": 3,
            "similarity_score": 0.45,
        },
    ]

    reranked = reranker.rerank(
        "material breach termination rights", candidates, top_k=2, is_neural=False
    )
    assert len(reranked) == 2
    assert reranked[0]["chunk_id"] == "c2"
    assert reranked[0]["score"] > reranked[1]["score"]
    assert "Termination and Cancellation" in reranked[0]["citation"]


def test_retrieval_grounded_answer(test_retrieval_service):
    chunks = [
        {
            "chunk_id": "c1",
            "text": "In the event of an uncured breach, either party may terminate this agreement upon 30 days prior written notice.",
            "section": "Termination for Cause",
            "clause_type": "termination",
            "page_number": 5,
        },
        {
            "chunk_id": "c2",
            "text": "Contractor shall maintain commercial general liability insurance of at least $1,000,000 per occurrence.",
            "section": "Insurance Requirements",
            "clause_type": "insurance",
            "page_number": 7,
        },
    ]

    test_retrieval_service.store.upsert_chunks("user_100", "doc_contract1", chunks)

    res = test_retrieval_service.retrieve(
        query="What is the notice period required to terminate for breach?",
        user_id="user_100",
        document_id="doc_contract1",
        top_k=2,
        min_score=0.25,
    )

    assert res["insufficient_information"] is False
    assert len(res["results"]) > 0
    top_result = res["results"][0]
    assert top_result["chunk_id"] == "c1"
    assert "Termination for Cause" in top_result["citation"]
    assert "Page 5" in top_result["citation"]
    assert len(res["citations"]) > 0
    assert "30 days" in res["answer"] or "terminate" in res["answer"].lower()


def test_insufficient_information_hallucination_defense(test_retrieval_service):
    chunks = [
        {
            "chunk_id": "c1",
            "text": "This agreement is governed by the laws of the State of Delaware.",
            "section": "Governing Law",
            "clause_type": "governing_law",
            "page_number": 1,
        }
    ]

    test_retrieval_service.store.upsert_chunks("user_100", "doc_legal", chunks)

    res = test_retrieval_service.retrieve(
        query="What are the cryptocurrency severance bonuses for interstellar spacecraft pilots?",
        user_id="user_100",
        document_id="doc_legal",
        top_k=2,
        min_score=0.25,
    )

    assert res["insufficient_information"] is True
    assert "Insufficient information" in res["message"]


def test_gemini_grounded_answer_synthesis_mocked(test_retrieval_service, monkeypatch):
    expected_answer = "According to Page 2, Section 'Termination', either party may terminate with 30 days notice."

    # Simulate a configured Gemini key so the mocked LLM path runs even in CI without .env
    monkeypatch.setattr("services.retrieval_service.llm_client.is_llm_available", lambda: True)
    monkeypatch.setattr(
        "services.retrieval_service.llm_client.generate_structured",
        lambda **kwargs: GroundedAnswerSchema(is_supported=True, answer=expected_answer),
    )

    passages = [
        {
            "chunk_id": "c1",
            "text": "Either party may terminate upon 30 days notice.",
            "citation": "Page 2, Section: 'Termination' [termination]",
            "score": 0.85,
        }
    ]

    synthesis = test_retrieval_service._synthesize_grounded_answer("How can we terminate?", passages)
    assert synthesis["is_supported"] is True
    assert synthesis["answer"] == expected_answer


def test_gemini_unsupported_abstention_override(test_retrieval_service, monkeypatch):
    chunks = [
        {
            "chunk_id": "c1",
            "text": "Either party may terminate this agreement upon 30 days written notice.",
            "section": "Termination",
            "clause_type": "termination",
            "page_number": 2,
        }
    ]
    test_retrieval_service.store.upsert_chunks("user_101", "doc_refuse", chunks)

    # Simulate a configured Gemini key so the mocked LLM path runs even in CI without .env
    monkeypatch.setattr("services.retrieval_service.llm_client.is_llm_available", lambda: True)
    monkeypatch.setattr(
        "services.retrieval_service.llm_client.generate_structured",
        lambda **kwargs: GroundedAnswerSchema(
            is_supported=False,
            answer="The contract does not specify any severance pay amount upon termination.",
        ),
    )

    res = test_retrieval_service.retrieve(
        query="What is the exact severance payout upon termination?",
        user_id="user_101",
        document_id="doc_refuse",
        top_k=2,
        min_score=0.10,
    )
    assert res["insufficient_information"] is True
    assert "does not specify" in res["answer"].lower()


def test_self_healing_reindex_from_fallback_chunks(test_retrieval_service):
    fallback = [
        {
            "chunk_id": "fb_1",
            "text": "The Purchaser shall pay an initial advance of INR 15,00,000 via RTGS prior to execution.",
            "section": "2. PURCHASE CONSIDERATION & PAYMENT SCHEDULE",
            "clause_type": "Payment Terms & Consideration",
            "page_number": 2,
        },
        {
            "chunk_id": "fb_2",
            "text": "Exclusive covered car parking space bearing No. B2-P18 is included in Basement-2.",
            "section": "1. SUBJECT MATTER & PROPERTY SCHEDULE",
            "clause_type": "Property Schedule & Conveyance",
            "page_number": 2,
        },
    ]

    # Vector store starts empty; fallback_chunks must auto-index and answer without error.
    res = test_retrieval_service.retrieve(
        query="What is the car parking slot number?",
        user_id="user_reheal",
        document_id="doc_reheal",
        top_k=3,
        min_score=0.15,
        fallback_chunks=fallback,
    )
    assert res["insufficient_information"] is False
    assert "B2-P18" in res["answer"]
    assert test_retrieval_service.store.count("user_reheal") == 2


def test_retrieval_recovers_in_memory_when_vector_store_raises(test_retrieval_service, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("Simulated Qdrant 503 outage")

    monkeypatch.setattr(test_retrieval_service.store, "search", boom)
    monkeypatch.setattr(test_retrieval_service.store, "upsert_chunks", boom)
    monkeypatch.setattr(test_retrieval_service.store, "get_document_chunks", boom)

    fallback = [
        {
            "chunk_id": "mem_1",
            "text": "Aggregate liability under this Agreement shall not exceed INR 25,00,000.",
            "section": "7. Limitation of Liability",
            "clause_type": "Limitation of Liability",
            "page_number": 4,
        },
    ]

    res = test_retrieval_service.retrieve(
        query="What is the aggregate liability cap?",
        user_id="user_outage",
        document_id="doc_outage",
        top_k=3,
        min_score=0.15,
        fallback_chunks=fallback,
    )
    assert res["insufficient_information"] is False
    assert "25,00,000" in res["answer"]


def test_out_of_scope_refused_when_llm_falls_back_offline(test_retrieval_service, monkeypatch):
    chunks = [
        {
            "chunk_id": "c1",
            "text": "This agreement is governed by the laws of the State of Delaware.",
            "section": "Governing Law",
            "clause_type": "governing_law",
            "page_number": 1,
        }
    ]
    test_retrieval_service.store.upsert_chunks("user_fb_oos", "doc_fb_oos", chunks)

    # Simulate Gemini key configured (is_llm_available=True) but transient API failure (generate_structured=None)
    monkeypatch.setattr("services.retrieval_service.llm_client.is_llm_available", lambda: True)
    monkeypatch.setattr("services.retrieval_service.llm_client.generate_structured", lambda **kwargs: None)

    res = test_retrieval_service.retrieve(
        query="What is the daily cafeteria lunch allowance for remote employees?",
        user_id="user_fb_oos",
        document_id="doc_fb_oos",
        top_k=2,
        min_score=0.25,
    )
    assert res["insufficient_information"] is True
    assert "not found in the contract" in res["answer"].lower()
    assert res["results"] == []


def test_library_search_finds_liability_cap_across_docs_even_with_stale_vectors(
    test_retrieval_service, monkeypatch
):
    """Regression: library search must find exact clauses across multiple contracts with shared chunk_ids even when dense vectors miss."""
    monkeypatch.setattr("services.retrieval_service.llm_client.is_llm_available", lambda: False)

    v1_chunks = [
        {
            "chunk_id": "chunk_0001",
            "text": "9.1 Unilateral Termination by Vendor. Vendor may terminate immediately without notice if invoice is overdue.",
            "section": "9. TERMINATION, DEFAULT AND FORFEITURE",
            "clause_type": "Termination",
            "page_number": 4,
        },
        {
            "chunk_id": "chunk_0002",
            "text": "8.1 Limitation of Liability. Vendor's total aggregate liability shall not exceed one (1) month of fees paid, while Client has unlimited liability.",
            "section": "8. LIMITATION OF LIABILITY",
            "clause_type": "Limitation of Liability",
            "page_number": 3,
        },
    ]
    v2_chunks = [
        {
            "chunk_id": "chunk_0001",
            "text": "10.2 Pro-Rata Settlement & 30-Day Exit Transition. Upon early termination, Client pays strictly for delivered milestones.",
            "section": "10. TERMINATION AND EXIT TRANSITION ASSISTANCE",
            "clause_type": "Termination",
            "page_number": 4,
        },
        {
            "chunk_id": "chunk_0002",
            "text": "7.1 Mutual Liability Cap. Each party's aggregate liability under this Agreement shall not exceed twelve (12) months of fees paid.",
            "section": "7. LIMITATION OF LIABILITY",
            "clause_type": "Limitation of Liability",
            "page_number": 3,
        },
    ]

    test_retrieval_service.store.upsert_chunks("user_lib", "doc_v1", v1_chunks)
    test_retrieval_service.store.upsert_chunks("user_lib", "doc_v2", v2_chunks)

    # Simulate legacy/mismatched dense vectors returning ONLY low-similarity Termination chunks (exact screenshot bug).
    def stale_dense_search(user_id, query_vector, document_id=None, top_k=5):
        return [
            {
                "vector_id": "stale_1",
                "chunk_id": "chunk_0001",
                "document_id": "doc_v2",
                "user_id": user_id,
                "text": v2_chunks[0]["text"],
                "similarity_score": 0.02,
                "page_number": 4,
                "section": v2_chunks[0]["section"],
                "clause_type": "Termination",
            },
            {
                "vector_id": "stale_2",
                "chunk_id": "chunk_0001",
                "document_id": "doc_v1",
                "user_id": user_id,
                "text": v1_chunks[0]["text"],
                "similarity_score": 0.01,
                "page_number": 4,
                "section": v1_chunks[0]["section"],
                "clause_type": "Termination",
            },
        ]

    monkeypatch.setattr(test_retrieval_service.store, "search", stale_dense_search)

    titles = {
        "doc_v1": "Aarav Kaveri MSA V1 Initial Vendor Draft",
        "doc_v2": "Aarav Kaveri MSA V2 Negotiated Balanced Draft",
    }
    res = test_retrieval_service.retrieve(
        query="Limitation of liability cap",
        user_id="user_lib",
        document_id=None,
        document_titles=titles,
        top_k=6,
        min_score=0.20,
    )

    assert res["insufficient_information"] is False
    assert len(res["results"]) >= 2
    returned_docs = {r["document_id"] for r in res["results"]}
    assert {"doc_v1", "doc_v2"}.issubset(returned_docs)
    for r in res["results"]:
        assert "liability" in r["text"].lower()
        assert r["score"] >= 0.45
    assert "Aarav Kaveri MSA V1" in res["answer"]
    assert "Aarav Kaveri MSA V2" in res["answer"]

    # Out-of-scope library query must return empty results (no irrelevant 1% match cards).
    oos = test_retrieval_service.retrieve(
        query="orbital spacecraft fuel reimbursement",
        user_id="user_lib",
        document_id=None,
        document_titles=titles,
        top_k=6,
        min_score=0.20,
    )
    assert oos["insufficient_information"] is True
    assert oos["results"] == []

