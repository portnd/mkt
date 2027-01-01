'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { FormState } from '../server/actions/form-state';
import * as content from '../server/actions/content-handlers';
import { reviewContentMedia, setContentMedia } from '../server/actions/content-media-handlers';
import * as production from '../server/actions/content-production-handlers';
import * as publishing from '../server/actions/content-publishing-handlers';
import * as workshop from '../server/actions/content-workshop-handlers';
import * as feedback from '../server/actions/feedback-handlers';
import * as growth from '../server/actions/growth-handlers';
import * as insight from '../server/actions/insight-handlers';
import * as handlers from '../server/actions/handlers';
import * as launch from '../server/actions/launch-handlers';
import * as research from '../server/actions/research-handlers';
import * as local from '../server/actions/local-search-handlers';
import * as media from '../server/actions/media-handlers';
import * as pipeline from '../server/actions/pipeline-handlers';
import { requireApi } from '../server/request';

/**
 * Server Actions: thin wrappers over `server/actions/handlers`, which validate every input (ids
 * included) and call the API with the signed-in user's token. Next.js rejects action POSTs
 * whose Origin is not this site (CSRF); the API authorizes each call.
 */

function finish(outcome: handlers.Outcome): FormState {
  if (outcome.revalidate !== undefined) revalidatePath(outcome.revalidate);
  if (outcome.redirectTo !== undefined) redirect(outcome.redirectTo);
  return outcome.state;
}

export async function createBrandAction(
  tenantId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await handlers.createBrand(await requireApi('/'), tenantId, form));
}

export async function setBrandToolsAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await handlers.setBrandTools(await requireApi('/'), tenantId, brandId, form));
}

export async function setReportChannelsAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await handlers.setReportChannels(await requireApi('/'), tenantId, brandId, form));
}

export async function setBusinessModelAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await handlers.setBusinessModel(await requireApi('/'), tenantId, brandId, form));
}

export async function addDocumentAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await handlers.addDocument(await requireApi('/'), tenantId, brandId, form));
}

export async function eraseDocumentAction(
  tenantId: string,
  brandId: string,
  documentId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await handlers.eraseDocument(await requireApi('/'), tenantId, brandId, documentId, form),
  );
}

export async function searchAction(
  tenantId: string,
  brandId: string,
  _previous: handlers.SearchState,
  form: FormData,
): Promise<handlers.SearchState> {
  return handlers.searchBrand(await requireApi('/'), tenantId, brandId, form);
}

export async function approveProfileAction(
  tenantId: string,
  brandId: string,
  version: number,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await handlers.approveProfile(await requireApi('/'), tenantId, brandId, version));
}

export async function requestExtractionAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await handlers.requestProfileExtraction(await requireApi('/'), tenantId, brandId));
}

export async function decideApprovalAction(
  tenantId: string,
  approvalId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await handlers.decideApproval(await requireApi('/'), tenantId, approvalId, form));
}

export async function addConnectionAction(
  tenantId: string,
  brandId: string,
  provider: 'search_console' | 'ga4' | 'meta_ads',
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await handlers.addConnection(await requireApi('/'), tenantId, brandId, provider, form),
  );
}

export async function setConnectionStatusAction(
  tenantId: string,
  brandId: string,
  connectionId: string,
  status: 'active' | 'paused',
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await handlers.setConnectionStatus(
      await requireApi('/'),
      tenantId,
      brandId,
      connectionId,
      status,
    ),
  );
}

export async function setRequirementStatusAction(
  tenantId: string,
  brandId: string,
  key: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await handlers.setRequirementStatus(await requireApi('/'), tenantId, brandId, key, form),
  );
}

export async function acknowledgeAnomalyAction(
  tenantId: string,
  brandId: string,
  anomalyId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await handlers.acknowledgeAnomaly(await requireApi('/'), tenantId, brandId, anomalyId),
  );
}

// B2B pipeline (ADR 0036).

export async function saveIcpAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await pipeline.saveIcp(await requireApi('/'), tenantId, brandId, form));
}

export async function createAccountAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await pipeline.createAccount(await requireApi('/'), tenantId, brandId, form));
}

export async function reviewAccountAction(
  tenantId: string,
  brandId: string,
  accountId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.reviewAccount(await requireApi('/'), tenantId, brandId, accountId, form),
  );
}

export async function addContactAction(
  tenantId: string,
  brandId: string,
  accountId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.addContact(await requireApi('/'), tenantId, brandId, accountId, form),
  );
}

export async function optOutContactAction(
  tenantId: string,
  brandId: string,
  accountId: string,
  contactId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.optOutContact(await requireApi('/'), tenantId, brandId, accountId, contactId),
  );
}

export async function createDealAction(
  tenantId: string,
  brandId: string,
  accountId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.createDeal(await requireApi('/'), tenantId, brandId, accountId, form),
  );
}

export async function moveDealStageAction(
  tenantId: string,
  brandId: string,
  dealId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.moveDealStage(await requireApi('/'), tenantId, brandId, dealId, form),
  );
}

export async function submitForApprovalAction(
  kind: 'outreach' | 'proposals',
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.submitForApproval(await requireApi('/'), kind, tenantId, brandId, itemId),
  );
}

export async function decideReviewAction(
  kind: 'outreach' | 'proposals',
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.decideReview(await requireApi('/'), kind, tenantId, brandId, itemId, form),
  );
}

export async function markSentAction(
  kind: 'outreach' | 'proposals',
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await pipeline.markSent(await requireApi('/'), kind, tenantId, brandId, itemId));
}

export async function recordProposalOutcomeAction(
  tenantId: string,
  brandId: string,
  proposalId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await pipeline.recordProposalOutcome(
      await requireApi('/'),
      tenantId,
      brandId,
      proposalId,
      form,
    ),
  );
}

// Content Engine (ADR 0037).

export async function createContentAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await content.createContentItem(await requireApi('/'), tenantId, brandId, form));
}

export async function updateContentAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await content.updateContentItem(await requireApi('/'), tenantId, brandId, itemId, form),
  );
}

export async function checkContentAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await content.checkContentGuardrails(await requireApi('/'), tenantId, brandId, itemId),
  );
}

export async function moveContentAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  action: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await content.moveContentItem(await requireApi('/'), tenantId, brandId, itemId, action),
  );
}

export async function setContentMediaAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  assetIds: readonly string[],
): Promise<FormState> {
  return finish(await setContentMedia(await requireApi('/'), tenantId, brandId, itemId, assetIds));
}

export async function reviewContentMediaAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await reviewContentMedia(await requireApi('/'), tenantId, brandId, itemId, form));
}

export async function connectChannelsAction(
  tenantId: string,
  brandId: string,
  token: string,
  pageId?: string,
): Promise<publishing.ConnectState> {
  const { revalidate, ...result } = await publishing.connectChannels(
    await requireApi('/'),
    tenantId,
    brandId,
    token,
    pageId,
  );
  if (revalidate !== undefined) revalidatePath(revalidate);
  return result;
}

export async function setAutoPostAction(
  tenantId: string,
  brandId: string,
  channel: string,
  on: boolean,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await publishing.setAutoPost(await requireApi('/'), tenantId, brandId, channel, on),
  );
}

export async function markNotPostedAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await publishing.markNotPosted(await requireApi('/'), tenantId, brandId, itemId));
}

// The production queue and the ideas to pick from (ADR 0062).

export async function askForIdeasAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await production.askForIdeas(await requireApi('/'), tenantId, brandId));
}

export async function cancelIdeasAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await production.cancelIdeas(await requireApi('/'), tenantId, brandId));
}

export async function orderPieceAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await production.orderPiece(await requireApi('/'), tenantId, brandId, itemId, form),
  );
}

/** Keeps an approved piece as a template (ADR 0068). */
export async function keepTemplateAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await production.keepTemplate(await requireApi('/'), tenantId, brandId, form));
}

/** A trial piece for a story no approved piece tells yet (ADR 0068). */
export async function orderTemplateTrialAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await production.orderTemplateTrial(await requireApi('/'), tenantId, brandId, form),
  );
}

export async function cancelPieceAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await production.cancelPiece(await requireApi('/'), tenantId, brandId, itemId));
}

/** Connects a computer that starts Claude; its key comes back in the state, only this once. */
export async function connectHelperAction(
  tenantId: string,
  brandId: string,
  _previous: production.HelperKeyState,
  form: FormData,
): Promise<production.HelperKeyState> {
  const outcome = await production.connectHelper(await requireApi('/'), tenantId, brandId, form);
  if (outcome.revalidate !== undefined) revalidatePath(outcome.revalidate);
  return outcome.state;
}

export async function disconnectHelperAction(
  tenantId: string,
  brandId: string,
  helperId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await production.disconnectHelper(await requireApi('/'), tenantId, brandId, helperId),
  );
}

export async function orderIdeasAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await production.orderIdeas(await requireApi('/'), tenantId, brandId, form));
}

export async function reviewContentAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await content.reviewContentItem(await requireApi('/'), tenantId, brandId, itemId, form),
  );
}

export async function scheduleContentAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await content.scheduleContentItem(await requireApi('/'), tenantId, brandId, itemId, form),
  );
}

export async function publishContentAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await content.publishContentItem(await requireApi('/'), tenantId, brandId, itemId, form),
  );
}

export async function recordContentMetricsAction(
  tenantId: string,
  brandId: string,
  itemId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await content.recordContentMetrics(await requireApi('/'), tenantId, brandId, itemId, form),
  );
}

// Feedback Loop (ADR 0038).

export async function createGapTopicAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await feedback.createTopic(await requireApi('/'), tenantId, brandId, form));
}

export async function moveGapTopicAction(
  tenantId: string,
  brandId: string,
  topicId: string,
  move: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await feedback.moveTopic(await requireApi('/'), tenantId, brandId, topicId, move));
}

export async function reviewGapDocumentAction(
  tenantId: string,
  brandId: string,
  documentId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await feedback.reviewGapDocument(await requireApi('/'), tenantId, brandId, documentId, form),
  );
}

// Growth Content Loop (ADR 0040).

export async function setTrendStatusAction(
  tenantId: string,
  brandId: string,
  signalId: string,
  status: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await growth.setTrendStatus(await requireApi('/'), tenantId, brandId, signalId, status),
  );
}

export async function requestInspirationReadingAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await growth.requestInspirationReading(await requireApi('/'), tenantId, brandId));
}

export async function addInspirationAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await growth.addInspiration(await requireApi('/'), tenantId, brandId, form));
}

/** Makes a send-only key for a bot; the key comes back in the state, only this once (ADR 0077). */
export async function createInboxKeyAction(
  tenantId: string,
  brandId: string,
  _previous: growth.InboxKeyState,
  form: FormData,
): Promise<growth.InboxKeyState> {
  const outcome = await growth.createInboxKey(await requireApi('/'), tenantId, brandId, form);
  if (outcome.revalidate !== undefined) revalidatePath(outcome.revalidate);
  return outcome.state;
}

export async function askInboxQuestionAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await growth.askInboxQuestion(await requireApi('/'), tenantId, brandId, form));
}

export async function withdrawInboxQuestionAction(
  tenantId: string,
  brandId: string,
  questionId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await growth.withdrawInboxQuestion(await requireApi('/'), tenantId, brandId, questionId),
  );
}

export async function revokeInboxKeyAction(
  tenantId: string,
  brandId: string,
  keyId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await growth.revokeInboxKey(await requireApi('/'), tenantId, brandId, keyId));
}

export async function setInspirationStatusAction(
  tenantId: string,
  brandId: string,
  linkId: string,
  status: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await growth.setInspirationStatus(await requireApi('/'), tenantId, brandId, linkId, status),
  );
}

export async function decideLessonAction(
  tenantId: string,
  brandId: string,
  lessonId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await growth.decideLesson(await requireApi('/'), tenantId, brandId, lessonId, form),
  );
}

export async function proposeLessonRetirementAction(
  tenantId: string,
  brandId: string,
  lessonId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await growth.proposeLessonRetirement(await requireApi('/'), tenantId, brandId, lessonId),
  );
}

export async function saveGrowthSettingsAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await growth.saveGrowthSettings(await requireApi('/'), tenantId, brandId, form));
}

// Media Engine L1 (ADR 0042): records only; nothing here changes anything in Ads Manager.

export async function updateMediaGuardrailsAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await media.updateGuardrails(await requireApi('/'), tenantId, brandId, form));
}

export async function setMediaKillSwitchAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await media.setKillSwitch(await requireApi('/'), tenantId, brandId, form));
}

export async function decideBudgetProposalAction(
  tenantId: string,
  brandId: string,
  proposalId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await media.decideBudgetProposal(await requireApi('/'), tenantId, brandId, proposalId, form),
  );
}

export async function markBudgetProposalAppliedAction(
  tenantId: string,
  brandId: string,
  proposalId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await media.markProposalApplied(await requireApi('/'), tenantId, brandId, proposalId, form),
  );
}

// Local Search (ADR 0050): records and approvals only; nothing is posted on Google or sent.

export async function recordLocalLocationAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await local.recordLocation(await requireApi('/'), tenantId, brandId, form));
}

export async function updateLocalLocationAction(
  tenantId: string,
  brandId: string,
  locationId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await local.updateLocation(await requireApi('/'), tenantId, brandId, locationId, form),
  );
}

export async function recordLocalRatingAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await local.recordRating(await requireApi('/'), tenantId, brandId, form));
}

export async function importLocalReviewsAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await local.importReviews(await requireApi('/'), tenantId, brandId, form));
}

export async function resolveReviewEscalationAction(
  tenantId: string,
  brandId: string,
  reviewId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await local.resolveEscalation(await requireApi('/'), tenantId, brandId, reviewId, form),
  );
}

export async function draftReviewReplyAction(
  tenantId: string,
  brandId: string,
  reviewId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await local.draftReply(await requireApi('/'), tenantId, brandId, reviewId, form));
}

export async function updateReviewReplyAction(
  tenantId: string,
  brandId: string,
  replyId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await local.updateReply(await requireApi('/'), tenantId, brandId, replyId, form));
}

export async function submitReviewReplyAction(
  tenantId: string,
  brandId: string,
  replyId: string,
): Promise<FormState> {
  return finish(
    await local.itemStep(await requireApi('/'), 'submitReply', tenantId, brandId, replyId),
  );
}

export async function markReviewReplyPostedAction(
  tenantId: string,
  brandId: string,
  replyId: string,
): Promise<FormState> {
  return finish(
    await local.itemStep(await requireApi('/'), 'markReplyPosted', tenantId, brandId, replyId),
  );
}

export async function decideReviewReplyAction(
  tenantId: string,
  brandId: string,
  replyId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await local.decideItem(await requireApi('/'), 'reply', tenantId, brandId, replyId, form),
  );
}

export async function createReviewRequestAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await local.createRequest(await requireApi('/'), tenantId, brandId, form));
}

export async function updateReviewRequestAction(
  tenantId: string,
  brandId: string,
  requestId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await local.updateRequest(await requireApi('/'), tenantId, brandId, requestId, form),
  );
}

export async function submitReviewRequestAction(
  tenantId: string,
  brandId: string,
  requestId: string,
): Promise<FormState> {
  return finish(
    await local.itemStep(await requireApi('/'), 'submitRequest', tenantId, brandId, requestId),
  );
}

export async function markReviewRequestSentAction(
  tenantId: string,
  brandId: string,
  requestId: string,
): Promise<FormState> {
  return finish(
    await local.itemStep(await requireApi('/'), 'markRequestSent', tenantId, brandId, requestId),
  );
}

export async function decideReviewRequestAction(
  tenantId: string,
  brandId: string,
  requestId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await local.decideItem(await requireApi('/'), 'request', tenantId, brandId, requestId, form),
  );
}

export async function generateAreaPagesAction(
  tenantId: string,
  brandId: string,
): Promise<FormState> {
  return finish(await local.generateAreaPages(await requireApi('/'), tenantId, brandId));
}

export async function recordGeoFactCheckAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await local.recordFactCheck(await requireApi('/'), tenantId, brandId, form));
}

export async function resolveGeoFactCheckAction(
  tenantId: string,
  brandId: string,
  factCheckId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await local.resolveFactCheck(await requireApi('/'), tenantId, brandId, factCheckId, form),
  );
}

// Insight (ADR 0035).

export async function decidePersonaAction(
  tenantId: string,
  brandId: string,
  personaId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await insight.decidePersona(await requireApi('/'), tenantId, brandId, personaId, form),
  );
}

export async function retirePersonaAction(
  tenantId: string,
  brandId: string,
  personaId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await insight.retirePersona(await requireApi('/'), tenantId, brandId, personaId));
}

export async function decidePlannerExportAction(
  tenantId: string,
  brandId: string,
  exportId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await insight.decidePlannerExport(await requireApi('/'), tenantId, brandId, exportId, form),
  );
}

// Website launches (ADR 0044 as amended by ADR 0047).

export async function saveLaunchIntakeAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await launch.saveIntake(await requireApi('/'), tenantId, brandId, form));
}

export async function approveLaunchIntakeAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await launch.approveIntake(await requireApi('/'), tenantId, brandId));
}

export async function reopenLaunchAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await launch.reopen(await requireApi('/'), tenantId, brandId, form));
}

export async function startLaunchStrategyAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await launch.startStrategy(await requireApi('/'), tenantId, brandId));
}

// Brand research (ADR 0047).

export async function saveResearchScopeAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await research.saveScope(await requireApi('/'), tenantId, brandId, form));
}

export async function submitResearchAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await research.submitResearch(await requireApi('/'), tenantId, brandId));
}

export async function decideResearchAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await research.decideResearch(await requireApi('/'), tenantId, brandId, form));
}

export async function reopenResearchAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await research.reopenResearch(await requireApi('/'), tenantId, brandId, form));
}

export async function setResearchWaiverAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await research.setWaiver(await requireApi('/'), tenantId, brandId, form));
}

export async function clearResearchWaiverAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await research.clearWaiver(await requireApi('/'), tenantId, brandId));
}

export async function sendOpportunityToContentAction(
  tenantId: string,
  brandId: string,
  opportunityId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await research.sendToContent(await requireApi('/'), tenantId, brandId, opportunityId),
  );
}

export async function captureGeoBaselineAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(await research.captureGeoBaseline(await requireApi('/'), tenantId, brandId));
}

export async function requestPerformanceRunAction(
  tenantId: string,
  brandId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await research.requestPerformanceRun(await requireApi('/'), tenantId, brandId, form),
  );
}

// A brand's workshop, curated by the team (ADR 0067).

export async function findWorkshopUsesAction(
  tenantId: string,
  brandId: string,
  path: string,
): Promise<workshop.UsesAnswer> {
  return workshop.findUses(await requireApi('/'), tenantId, brandId, path);
}

export async function removeWorkshopFilesAction(
  tenantId: string,
  brandId: string,
  files: readonly { readonly path: string; readonly sha256: string }[],
): Promise<FormState> {
  return finish(await workshop.removeFiles(await requireApi('/'), tenantId, brandId, files));
}

export async function recordWorkshopAddedAction(
  tenantId: string,
  brandId: string,
  added: {
    readonly folder: 'raw' | 'music';
    readonly names: readonly string[];
    readonly source: unknown;
  },
): Promise<FormState> {
  return finish(await workshop.recordAdded(await requireApi('/'), tenantId, brandId, added));
}

export async function switchTemplateAction(
  tenantId: string,
  brandId: string,
  name: string,
  sha256: string,
  on: boolean,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await workshop.switchTemplate(await requireApi('/'), tenantId, brandId, name, sha256, on),
  );
}
