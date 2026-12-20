// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import { TeamDecisionForm } from './team-decision-form';

afterEach(cleanup);

function actionReturning(state: FormState) {
  const seen: Record<string, FormDataEntryValue>[] = [];
  const action = vi.fn((_previous: FormState, form: FormData) => {
    seen.push(Object.fromEntries(form.entries()));
    return Promise.resolve(state);
  });
  return { action, seen };
}

const base = {
  canPass: true,
  canApprove: false,
  canSendBack: true,
  needsListening: false,
  sendBackLabel: 'ขอให้แก้',
} as const;

describe('TeamDecisionForm', () => {
  it('sends the piece to go on to along with the decision, so the page can move on', async () => {
    const user = userEvent.setup();
    const { action, seen } = actionReturning({ status: 'success', message: 'ส่งแล้ว' });
    render(
      <TeamDecisionForm {...base} action={action} next="01a28cd1-0000-7000-8000-000000000009" />,
    );
    await user.click(screen.getByRole('button', { name: 'ผ่าน ส่งให้ลูกค้า' }));
    await waitFor(() => {
      expect(seen).toEqual([
        expect.objectContaining({
          decision: 'pass_to_client',
          next: '01a28cd1-0000-7000-8000-000000000009',
        }),
      ]);
    });
  });

  it('sends no next when none is left, so the list is where it goes', async () => {
    const user = userEvent.setup();
    const { action, seen } = actionReturning({ status: 'success', message: 'ส่งแล้ว' });
    render(<TeamDecisionForm {...base} action={action} />);
    await user.click(screen.getByRole('button', { name: 'ผ่าน ส่งให้ลูกค้า' }));
    await waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    expect(seen[0]).not.toHaveProperty('next');
  });

  it('asks to listen first only when nobody has, with the clear tick box', () => {
    const { action } = actionReturning({ status: 'idle' });
    render(<TeamDecisionForm {...base} action={action} needsListening />);
    expect(screen.getByRole('checkbox', { name: /เปิดคลิปฟังเสียงจนจบแล้ว/ })).toBeTruthy();
  });
});
