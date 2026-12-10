"""Chapter 02 B5: the /api/query answer step as an LCEL chain, plus source-ID validation.

    prepare (RunnableLambda) | ANSWER_PROMPT (ChatPromptTemplate) | model (ChatOpenAI) | read_message (RunnableLambda)

- The prompt keeps the existing messages exactly: same system text, same JSON human payload (built by
  api.index.build_messages). The route (regulation/prevention) travels only as prompt data.
- Retrieved content is untrusted data. It is only ever placed inside the JSON payload, never into the template
  itself, so braces or instructions in a chunk cannot change the prompt.
- The model is built by the caller per request (counted httpx client, timeout, max_retries=0), so every existing
  execution control stays where it was.
- Source validation (B1 validate_sources applied to the API): every chunk ID the answer cites must be one of the
  candidates retrieved for this request. An answer citing an unknown ID is rejected and replaced by an abstention.
  Semantic grounding (does the chunk really say that?) stays a manual check.
"""
import re

from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda

ANSWER_PROMPT = ChatPromptTemplate.from_messages([("system", "{system}"), ("human", "{payload}")])

# Chunk IDs are <sha256 hex>:<page>:<offset> (scripts/pdf_quality.py). Anything of that shape in the answer is a citation.
CHUNK_ID = re.compile(r"[0-9a-f]{64}:\d+:\d+")
REJECTED_ANSWER = "출처 검증에 실패해 답변을 보류합니다. 교육용 파일럿입니다."


def prepare(messages: list) -> dict:
    """[(system, text), (human, payload)] from build_messages -> template variables."""
    (role_s, system), (role_h, payload) = messages
    if (role_s, role_h) != ("system", "human"):
        raise ValueError("unexpected message roles")
    return {"system": system, "payload": payload}


def build_answer_chain(model, read_message):
    """prepare | prompt | model | read_message. read_message(AIMessage) -> dict with the answer and usage fields."""
    return RunnableLambda(prepare) | ANSWER_PROMPT | model | RunnableLambda(read_message)


def check_citations(answer: str, evidence: list) -> dict:
    """Which chunk IDs the answer cites, and which of them were not retrieved for this request."""
    allowed = {str(e["id"]) for e in evidence}
    cited = list(dict.fromkeys(CHUNK_ID.findall(answer)))
    unknown = [c for c in cited if c not in allowed]
    status = "rejected" if unknown else ("ok" if cited else "none")
    return {"status": status, "cited": cited, "unknown": unknown}
