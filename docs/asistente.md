# Asistente de repuestos (SE-02)

El módulo `src/assistant/` orquesta las consultas libres al asistente. La inferencia, los embeddings (EmbeddingGemma, 768 dimensiones) y el índice HNSW son del equipo IA. El backend los consume a través de `AssistantGateway`.

## Contrato del gateway

`query({ text, vehicle?, locale, signal })` devuelve:

- `status`: ANSWER, CLARIFY o ABSTAIN;
- `interpretation`;
- `clarification`, opcional;
- `candidates`: una lista de `{ productPublicId, confidence (0 a 1), chunks: [{ knowledgeChunkPublicId, page, section }] }`.

Por defecto se usa `NullAssistantGateway`, que siempre responde "no disponible", así que toda consulta termina en contingencia hasta que IA entregue su implementación. Para conectarla, se cambia el provider `ASSISTANT_GATEWAY` en `assistant.module.ts`.

Por confirmar con el Líder IA:
- la forma exacta de la respuesta y la escala de la confianza;
- el modelo y la versión de los embeddings;
- si las fuentes retiradas se filtran en la consulta vectorial (el backend las vuelve a revisar de todos modos);
- si se agrega un estado propio para la contingencia en lugar de ABSTAIN.

## Reglas

- **Texto:** obligatorio, hasta 1000 caracteres. El vehículo es opcional: `carId` o texto. El canal es WEB por defecto.
- **Verificación de candidatos:** se descarta el candidato cuyo Product no está activo, y también el que no cita al menos un KnowledgeChunk activo de una TechnicalSource activa y sin `retired_at`. Las citas que no cumplen se quitan.
- **Umbrales** (constantes en `assistant.rules.ts`; por confirmar con negocio si pasan a SystemParameter):
  - Se toma la mayor confianza de los candidatos que quedan.
  - Menos de 0,50: ABSTAIN, con el mensaje de que no hay información documentada suficiente.
  - De 0,50 a 0,70: ANSWER con `lowConfidence` y un aviso.
  - Más de 0,70: ANSWER.
  - Se devuelven hasta 5 candidatos, de mayor a menor confianza.
- **CLARIFY:** devuelve la pregunta y ninguna pieza.
- **Sugerencias:** los candidatos tienen `suggestion = true` y no traen compatibilidad confirmada. Solo pasan a cotización con `confirmAssistantCandidate`, que guarda `chosen_product_id`.
- **Contingencia:**
  - El límite son 10 s; al vencer, la llamada se cancela con `AbortController`.
  - Si vence o falla, la respuesta es `fallback = true`, sugiere `searchByCode` y `searchByVehicle`, y se guarda ABSTAIN con `interpretation = { reason: 'TIMEOUT' | 'UNAVAILABLE' }`.
  - Nunca se devuelve un error técnico.
- **Registro:** cada consulta se guarda en AssistantQuery con `user_id` (nulo para visitantes), canal, `input_type = 'TEXT'`, texto, interpretación, estado, candidatos con sus fuentes, `trace_id` y `response_ms`. No se llama a la auditoría: la tabla es el registro.
- **Confirmación:**
  - Solo se acepta un candidato de esa consulta.
  - Solo puede confirmar el dueño: si la consulta es de un cliente, ese cliente; si es de un visitante, quien tenga el `queryId`.
  - Repetir la confirmación no falla.
  - Elegir otro repuesto después responde `CONFLICT` (por confirmar con negocio si se permite cambiar).
- **Acceso y CRUD:** `askAssistant` y `confirmAssistantCandidate` son públicas y leen el usuario si llega token. `assistantQueries` exige `assistant.query.read` (GERENTE, CATALOGO). Se quitó el CRUD genérico de AssistantQuery.
