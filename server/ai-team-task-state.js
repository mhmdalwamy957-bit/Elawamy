const ALREADY_APPROVED_STATUSES = new Set([
  'preparing_pr',
  'draft_pr_created',
  'preparing_final_review',
  'ai_review_changes_required',
  'final_review_preparation_failed',
  'final_review_checks_pending',
  'final_review_checks_failed',
  'awaiting_final_review',
  'awaiting_final_approval',
  'publish_dispatching',
  'publish_dispatched',
  'publish_pre_dispatch_failed',
  'publish_verification_failed',
  'publish_deployed',
  'publish_deployment_failed',
  'publish_result_unknown',
  'publish_dispatch_unknown'
]);

export function isElaWamyTaskDecisionAlreadyApplied(task = {}, action = '') {
  const status = String(task.status || '');
  const decision = String(task.decision || '');
  if (action === 'reject') return status === 'rejected' && decision === 'reject';
  if (action !== 'approve' || decision !== 'approve') return false;
  return ALREADY_APPROVED_STATUSES.has(status) || Number(task.pullRequestNumber || 0) > 0;
}
