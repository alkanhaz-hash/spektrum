import { createAnonymousQaService } from "@workspace/anonymous-qa";
import { app, auth, db, configureQaGuestApp } from "./firebase";
import { moderateText } from "./moderation-service";
import { notifyPushEvent } from "./push-events";

export { qaErrorMessage, QUESTION_MAX_LENGTH, ANSWER_MAX_LENGTH } from "@workspace/anonymous-qa";
export type { AnonymousQuestion } from "@workspace/anonymous-qa";
export const qaService = createAnonymousQaService(app, db, auth, async text => {
  const result = await moderateText(text, "tr");
  if (result.action === "rejected") throw new Error("Uygunsuz içerik nedeniyle gönderilemedi.");
}, configureQaGuestApp, (id, bearer) => notifyPushEvent("anonymousQuestionsV2", id, bearer));
export const {
  sendAnonymousQuestion, answerQuestion, deleteQuestion, getPublicAnsweredQuestion,
  getAnsweredQuestions, getUnansweredQuestions, listenAnsweredQuestions, listenUnansweredQuestions,
} = qaService;
