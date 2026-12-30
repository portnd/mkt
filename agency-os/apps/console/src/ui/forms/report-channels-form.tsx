'use client';

import type { ReactNode } from 'react';
import { IDLE, type FormState } from '../../server/actions/form-state';
import { REPORT_CHANNELS } from '../../server/actions/inputs';
import type { Brand } from '../../server/api/client';
import { Button } from '../components';
import { FormNotice } from './form-notice';
import { useActionForm, type FormAction } from './use-action-form';

const CHANNEL: Readonly<Record<(typeof REPORT_CHANNELS)[number], readonly [string, string]>> = {
  web: ['เว็บ', 'คนเข้าเว็บและการค้นหาบน Google'],
  instagram: ['Instagram', 'ผู้ติดตาม การเข้าถึง และโพสต์ที่คนชอบ'],
  facebook: ['Facebook', 'ผู้ติดตาม การเข้าถึง และโพสต์ที่คนชอบ'],
};

/** Chooses the channels this brand's report is about (ADR 0081), for the team and the client. */
export function ReportChannelsForm({
  action,
  channels,
}: {
  readonly action: FormAction<FormState>;
  readonly channels: Brand['reportChannels'];
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action, IDLE, null);
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label="ช่องทางในรายงาน"
      noValidate
    >
      {REPORT_CHANNELS.map((channel) => {
        const [name, about] = CHANNEL[channel];
        return (
          <label key={channel} className="flex min-h-11 items-start gap-3 py-1 text-sm">
            <input
              type="checkbox"
              name="channels"
              value={channel}
              defaultChecked={channels.length === 0 || channels.includes(channel)}
              aria-describedby={`report-${channel}`}
              className="mt-0.5 size-5 accent-accent"
            />
            <span>
              <span className="block font-medium text-ink">{name}</span>
              <span id={`report-${channel}`} className="block text-muted">
                {about}
              </span>
            </span>
          </label>
        );
      })}
      <FormNotice state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'บันทึก'}
      </Button>
    </form>
  );
}
