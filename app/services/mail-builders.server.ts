import { registerMail } from "./outbox.server";
import { feedbackArchitectMail } from "./feedback.server";
import { delayArchitectMail } from "./orders.server";
import { issueArchitectMail, issueMikadoMail } from "./delivery-issues.server";

export function registerMailBuilders() {
  registerMail("feedback-architect", feedbackArchitectMail);
  registerMail("delay-architect", delayArchitectMail);
  registerMail("issue-mikado", issueMikadoMail);
  registerMail("issue-architect", issueArchitectMail);
}
