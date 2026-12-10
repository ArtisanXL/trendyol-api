// Hand-built fixtures for customer questions: field names and types follow Trendyol's reference pages
// (docs/endpoints.md); every value is fabricated and nothing here maps to a real customer.

export function question(over: Record<string, unknown> = {}) {
  return {
    id: 1001,
    text: "Sample question text",
    customerId: 777,
    userName: "A*** B***",
    showUserName: false,
    status: "WAITING_FOR_ANSWER",
    public: true,
    productMainId: "MAIN-1",
    productName: "Sample Product",
    imageUrl: "https://example.invalid/i.jpg",
    webUrl: "https://example.invalid/p",
    creationDate: 1_700_000_000_000,
    ...over,
  };
}

export const answeredQuestion = question({
  id: 1002,
  status: "ANSWERED",
  answeredDateMessage: "Sample message",
  answer: { text: "Sample answer text", creationDate: 1_700_000_100_000, status: "PUBLISHED" },
});

export const rejectedQuestion = question({
  id: 1003,
  status: "REJECTED",
  rejectedAnswer: { text: "Sample rejected text", creationDate: 1_700_000_100_000 },
  rejectedDate: 1_700_000_200_000,
  reason: "Sample reason",
});

export function questionPage(content: unknown[], over: Record<string, unknown> = {}) {
  return {
    content,
    page: 0,
    size: 10,
    totalElements: content.length,
    totalPages: content.length === 0 ? 0 : 1,
    ...over,
  };
}

/** Stage answers the 200 of `answerQuestion` with an empty JSON object; the docs say a plain string. */
export const answerAcceptedObject = {};
export const answerAcceptedText = "Sample confirmation";
