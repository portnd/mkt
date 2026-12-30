// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import { BrandToolsForm } from './brand-tools-form';
import { ReportChannelsForm } from './report-channels-form';
import { TeamDecisionForm } from './team-decision-form';

afterEach(cleanup);

const OK: FormState = { status: 'success', message: 'เรียบร้อย' };
const actionReturning = (state: FormState) =>
  vi.fn<(previous: FormState, form: FormData) => Promise<FormState>>().mockResolvedValue(state);
const sent = (action: ReturnType<typeof actionReturning>) => {
  const form = action.mock.calls.at(-1)?.[1];
  return form === undefined ? [] : [...form.entries()];
};

describe('TeamDecisionForm', () => {
  const show = (
    state: FormState = OK,
    overrides: Partial<Parameters<typeof TeamDecisionForm>[0]> = {},
  ) => {
    const action = actionReturning(state);
    render(
      <TeamDecisionForm
        action={action}
        canPass
        canApprove
        canSendBack
        needsListening
        sendBackLabel="ขอให้แก้"
        {...overrides}
      />,
    );
    return action;
  };

  it('passes the piece to the client once the clip was heard', async () => {
    const user = userEvent.setup();
    const action = show();
    await user.click(screen.getByRole('checkbox', { name: /ฟังเสียงจนจบแล้ว/ }));
    await user.click(screen.getByRole('button', { name: 'ผ่าน ส่งให้ลูกค้า' }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(sent(action)).toEqual([
      ['soundHeard', 'yes'],
      ['decision', 'pass_to_client'],
    ]);
  });

  it('sends back with the words, and shows what is missing on the field', async () => {
    const user = userEvent.setup();
    const action = show({
      status: 'error',
      message: 'กรุณาตรวจสอบข้อมูลที่กรอก',
      fieldErrors: { comment: 'กรุณาบอกว่าต้องแก้ไขอะไร' },
    });
    await user.click(screen.getByRole('button', { name: 'ขอให้แก้' }));
    expect(action).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'ส่งให้ทีมแก้' }));
    expect(await screen.findByText('กรุณาบอกว่าต้องแก้ไขอะไร')).toBeTruthy();
    expect(screen.getByLabelText('อยากให้แก้ตรงไหน').getAttribute('aria-invalid')).toBe('true');
    expect(sent(action)).toContainEqual(['decision', 'request_changes']);
  });

  it('offers only the moves there are', () => {
    show(OK, { canPass: false, canApprove: false, canSendBack: false, needsListening: false });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('keeps approving for the client behind its own explanation', async () => {
    const user = userEvent.setup();
    const action = show();
    await user.click(screen.getByText('ลูกค้าให้เราตัดสินแทน'));
    await user.click(screen.getByRole('button', { name: 'อนุมัติแทนลูกค้า' }));
    await screen.findByRole('status');
    expect(sent(action)).toContainEqual(['decision', 'approve']);
  });
});

describe('BrandToolsForm', () => {
  it('starts from the saved switches and sends the ticked ones', async () => {
    const user = userEvent.setup();
    const action = actionReturning(OK);
    render(<BrandToolsForm action={action} tools={['booking']} />);
    await user.click(screen.getByRole('checkbox', { name: /^การจอง/ }));
    await user.click(screen.getByRole('checkbox', { name: /^โฆษณา/ }));
    await user.click(screen.getByRole('button', { name: 'บันทึก' }));
    await screen.findByRole('status');
    expect(sent(action)).toEqual([['tools', 'ads']]);
  });
});

describe('ReportChannelsForm', () => {
  it('ticks all when none was chosen yet, and sends the ones left ticked', async () => {
    const user = userEvent.setup();
    const action = actionReturning(OK);
    render(<ReportChannelsForm action={action} channels={[]} />);
    await user.click(screen.getByRole('checkbox', { name: /^เว็บ/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Facebook/ }));
    await user.click(screen.getByRole('button', { name: 'บันทึก' }));
    await screen.findByRole('status');
    expect(sent(action)).toEqual([['channels', 'instagram']]);
  });

  it('starts from the saved choice', () => {
    render(<ReportChannelsForm action={actionReturning(OK)} channels={['instagram']} />);
    const ticked = screen
      .getAllByRole<HTMLInputElement>('checkbox')
      .filter((box) => box.checked)
      .map((box) => box.value);
    expect(ticked).toEqual(['instagram']);
  });
});
