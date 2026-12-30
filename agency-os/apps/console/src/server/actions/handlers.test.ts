import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import {
  acknowledgeAnomaly,
  addDocument,
  addConnection,
  setConnectionStatus,
  approveProfile,
  createBrand,
  decideApproval,
  eraseDocument,
  requestProfileExtraction,
  searchBrand,
  setBrandTools,
  setReportChannels,
  setBusinessModel,
  setRequirementStatus,
} from './handlers';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const D = '01938f3e-0000-7000-8000-000000000003';
const A = '01938f3e-0000-7000-8000-000000000004';
const X = '01938f3e-0000-7000-8000-000000000005';

function stubApi(overrides: Partial<Record<keyof ApiClient, unknown>> = {}): ApiClient {
  const ok = () => Promise.resolve(undefined);
  return {
    createBrand: vi.fn(ok),
    setBusinessModel: vi.fn(ok),
    setBrandTools: vi.fn(ok),
    setReportChannels: vi.fn(ok),
    addDocument: vi.fn(ok),
    eraseDocument: vi.fn(ok),
    search: vi.fn(() => Promise.resolve([])),
    approveProfile: vi.fn(ok),
    requestProfileExtraction: vi.fn(() => Promise.resolve({ id: X })),
    decideApproval: vi.fn(ok),
    addConnection: vi.fn(ok),
    setConnectionStatus: vi.fn(ok),
    setRequirementStatus: vi.fn(ok),
    acknowledgeAnomaly: vi.fn(ok),
    ...overrides,
  } as unknown as ApiClient;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const forbidden = () => Promise.reject(new ApiProblem(403, 'FORBIDDEN', 'req-1'));

describe('setBusinessModel', () => {
  function modelForm(model: string, packs: readonly string[]): FormData {
    const data = new FormData();
    data.set('businessModel', model);
    for (const pack of packs) data.append('claimPacks', pack);
    return data;
  }

  it('sends the model and the ticked packs once each, in catalogue order', async () => {
    const api = stubApi();
    const outcome = await setBusinessModel(
      api,
      T,
      B,
      modelForm('quote_project', ['regulated_finance', 'financial_return', 'financial_return']),
    );
    expect(api.setBusinessModel).toHaveBeenCalledWith(T, B, {
      businessModel: 'quote_project',
      claimPacks: ['financial_return', 'regulated_finance'],
    });
    expect(outcome).toEqual({
      state: {
        status: 'success',
        message: 'บันทึกรูปแบบธุรกิจแล้ว ทุกส่วนของระบบจะใช้ playbook ของรูปแบบนี้',
      },
      revalidate: `/t/${T}/brands/${B}`,
    });
  });

  it('accepts no claim pack at all', async () => {
    const api = stubApi();
    await setBusinessModel(api, T, B, modelForm('ecommerce', []));
    expect(api.setBusinessModel).toHaveBeenCalledWith(T, B, {
      businessModel: 'ecommerce',
      claimPacks: [],
    });
  });

  it('reports a missing model or an unknown pack without calling the API', async () => {
    const api = stubApi();
    const missing = await setBusinessModel(api, T, B, modelForm('', []));
    expect(missing.state).toMatchObject({
      status: 'error',
      fieldErrors: { businessModel: 'กรุณาเลือกรูปแบบธุรกิจ' },
    });
    const file = new FormData();
    file.set('businessModel', 'quote_project');
    file.append('claimPacks', new Blob(['x']));
    const unknown = await setBusinessModel(api, T, B, file);
    expect(unknown.state.status).toBe('error');
    expect(api.setBusinessModel).not.toHaveBeenCalled();
  });

  it('rejects tampered ids and shows the API refusal in Thai', async () => {
    const api = stubApi();
    expect((await setBusinessModel(api, T, 'nope', modelForm('ecommerce', []))).state.status).toBe(
      'error',
    );
    expect(api.setBusinessModel).not.toHaveBeenCalled();
    const refused = await setBusinessModel(
      stubApi({ setBusinessModel: vi.fn(forbidden) }),
      T,
      B,
      modelForm('ecommerce', []),
    );
    expect(refused.state.status).toBe('error');
  });
});

describe('setBrandTools', () => {
  const ticked = (...tools: readonly (string | Blob)[]) => {
    const data = new FormData();
    for (const tool of tools) {
      if (typeof tool === 'string') data.append('tools', tool);
      else data.append('tools', tool);
    }
    return data;
  };

  it('switches on what is ticked and everything else off', async () => {
    const api = stubApi();
    const outcome = await setBrandTools(api, T, B, ticked('booking', 'ads'));
    expect(api.setBrandTools).toHaveBeenCalledWith(T, B, ['booking', 'ads']);
    expect(outcome).toMatchObject({
      state: { status: 'success' },
      revalidate: `/t/${T}/brands/${B}/settings`,
    });
    await setBrandTools(api, T, B, ticked());
    expect(api.setBrandTools).toHaveBeenLastCalledWith(T, B, []);
  });

  it('refuses an unknown tool, a file and a tampered id, and explains the API', async () => {
    const api = stubApi();
    for (const outcome of [
      await setBrandTools(api, T, B, ticked('crypto')),
      await setBrandTools(api, T, B, ticked(new Blob(['x']))),
      await setBrandTools(api, T, 'nope', ticked('booking')),
    ]) {
      expect(outcome.state.status).toBe('error');
    }
    expect(api.setBrandTools).not.toHaveBeenCalled();
    const refused = stubApi({ setBrandTools: vi.fn(forbidden) });
    expect((await setBrandTools(refused, T, B, ticked())).state.status).toBe('error');
  });
});

describe('setReportChannels', () => {
  const ticked = (...channels: readonly string[]) => {
    const data = new FormData();
    for (const channel of channels) data.append('channels', channel);
    return data;
  };

  it('saves the ticked channels', async () => {
    const api = stubApi();
    const outcome = await setReportChannels(api, T, B, ticked('instagram', 'facebook'));
    expect(api.setReportChannels).toHaveBeenCalledWith(T, B, ['instagram', 'facebook']);
    expect(outcome).toMatchObject({
      state: { status: 'success' },
      revalidate: `/t/${T}/brands/${B}/settings`,
    });
  });

  it('refuses none, an unknown one, a file and a tampered id, and explains the API', async () => {
    const api = stubApi();
    const file = new FormData();
    file.append('channels', new Blob(['x']));
    expect((await setReportChannels(api, T, B, ticked())).state).toMatchObject({
      status: 'error',
      fieldErrors: { form: 'เลือกอย่างน้อย 1 ช่องทาง' },
    });
    for (const outcome of [
      await setReportChannels(api, T, B, ticked('tiktok')),
      await setReportChannels(api, T, B, file),
      await setReportChannels(api, T, 'nope', ticked('web')),
    ]) {
      expect(outcome.state.status).toBe('error');
    }
    expect(api.setReportChannels).not.toHaveBeenCalled();
    const refused = stubApi({ setReportChannels: vi.fn(forbidden) });
    expect((await setReportChannels(refused, T, B, ticked('web'))).state.status).toBe('error');
  });
});

describe('createBrand', () => {
  it('creates the brand with the trimmed name and refreshes the brand list', async () => {
    const api = stubApi();
    const outcome = await createBrand(api, T, form({ name: '  Sound Healing  ' }));
    expect(api.createBrand).toHaveBeenCalledWith(T, 'Sound Healing');
    expect(outcome).toEqual({
      state: { status: 'success', message: 'สร้างแบรนด์ "Sound Healing" แล้ว' },
      revalidate: `/t/${T}`,
    });
  });

  it('reports an empty name on its field without calling the API', async () => {
    const api = stubApi();
    const outcome = await createBrand(api, T, form({ name: '   ' }));
    expect(outcome.state).toMatchObject({
      status: 'error',
      fieldErrors: { name: 'กรุณากรอกชื่อแบรนด์' },
    });
    expect(api.createBrand).not.toHaveBeenCalled();
  });

  it.each([['not-a-uuid'], [undefined], [42]])(
    'rejects a tampered tenant id %j',
    async (tenantId) => {
      const api = stubApi();
      const outcome = await createBrand(api, tenantId, form({ name: 'x' }));
      expect(outcome.state.status).toBe('error');
      expect(api.createBrand).not.toHaveBeenCalled();
    },
  );

  it('shows the API refusal in Thai', async () => {
    const outcome = await createBrand(
      stubApi({ createBrand: vi.fn(forbidden) }),
      T,
      form({ name: 'x' }),
    );
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'คุณไม่มีสิทธิ์ทำรายการนี้ (รหัสอ้างอิง req-1)',
    });
  });

  it('hides unexpected errors behind a generic message', async () => {
    const boom = () => Promise.reject(new Error('ECONNREFUSED 10.0.0.5:8080'));
    const outcome = await createBrand(
      stubApi({ createBrand: vi.fn(boom) }),
      T,
      form({ name: 'x' }),
    );
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'ไม่สามารถติดต่อระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    });
  });
});

describe('addDocument', () => {
  const valid = { kind: 'faq', title: ' FAQ ', text: ' ถาม ตอบ ', sourceUri: '' };

  it('adds the document without an empty source link', async () => {
    const api = stubApi();
    const outcome = await addDocument(api, T, B, form(valid));
    expect(api.addDocument).toHaveBeenCalledWith(T, B, {
      kind: 'faq',
      title: 'FAQ',
      text: 'ถาม ตอบ',
    });
    expect(outcome.revalidate).toBe(`/t/${T}/brands/${B}/documents`);
    expect(outcome.state.status).toBe('success');
  });

  it('passes a source link when given', async () => {
    const api = stubApi();
    await addDocument(api, T, B, form({ ...valid, sourceUri: ' https://example.com/a ' }));
    expect(api.addDocument).toHaveBeenCalledWith(T, B, {
      kind: 'faq',
      title: 'FAQ',
      text: 'ถาม ตอบ',
      sourceUri: 'https://example.com/a',
    });
  });

  it('reports every invalid field at once', async () => {
    const api = stubApi();
    const outcome = await addDocument(
      api,
      T,
      B,
      form({ kind: 'secret', title: '', text: '', sourceUri: 'javascript:alert(1)' }),
    );
    expect(outcome.state).toMatchObject({
      status: 'error',
      fieldErrors: {
        kind: 'กรุณาเลือกประเภทเอกสาร',
        title: 'กรุณากรอกชื่อเอกสาร',
        text: 'กรุณาใส่เนื้อหาเอกสาร',
        sourceUri: 'ลิงก์ต้นทางต้องขึ้นต้นด้วย http:// หรือ https://',
      },
    });
    expect(api.addDocument).not.toHaveBeenCalled();
  });

  it('rejects a tampered brand id', async () => {
    const api = stubApi();
    expect((await addDocument(api, T, '../admin', form(valid))).state.status).toBe('error');
    expect(api.addDocument).not.toHaveBeenCalled();
  });
});

describe('eraseDocument', () => {
  it('erases with the chosen legal reason', async () => {
    const api = stubApi();
    const outcome = await eraseDocument(api, T, B, D, form({ reason: 'data_subject_request' }));
    expect(api.eraseDocument).toHaveBeenCalledWith(T, B, D, 'data_subject_request');
    expect(outcome.state.status).toBe('success');
  });

  it('requires a reason', async () => {
    const api = stubApi();
    const outcome = await eraseDocument(api, T, B, D, form({}));
    expect(outcome.state).toMatchObject({ fieldErrors: { reason: 'กรุณาเลือกเหตุผลในการลบ' } });
    expect(api.eraseDocument).not.toHaveBeenCalled();
  });

  it('rejects a tampered document id', async () => {
    const api = stubApi();
    expect(
      (await eraseDocument(api, T, B, 'x', form({ reason: 'client_request' }))).state.status,
    ).toBe('error');
    expect(api.eraseDocument).not.toHaveBeenCalled();
  });
});

describe('searchBrand', () => {
  it('returns the hits with the trimmed query', async () => {
    const hits = [
      { documentId: D, documentTitle: 'T', documentKind: 'faq', content: 'c', score: 0.9 },
    ];
    const api = stubApi({ search: vi.fn(() => Promise.resolve(hits)) });
    expect(await searchBrand(api, T, B, form({ query: ' ราคา ' }))).toEqual({
      status: 'results',
      query: 'ราคา',
      hits,
    });
    expect(api.search).toHaveBeenCalledWith(T, B, 'ราคา');
  });

  it('asks for a query when it is empty', async () => {
    expect(await searchBrand(stubApi(), T, B, form({ query: ' ' }))).toMatchObject({
      status: 'error',
      fieldErrors: { query: 'กรุณาพิมพ์สิ่งที่ต้องการค้นหา' },
    });
  });

  it('explains API refusals and hides other failures', async () => {
    const refused = stubApi({
      search: vi.fn(() => Promise.reject(new ApiProblem(500, 'CONFIG_INVALID', undefined))),
    });
    expect(await searchBrand(refused, T, B, form({ query: 'x' }))).toMatchObject({
      status: 'error',
      message: expect.stringContaining('ยังตั้งค่าไม่ครบ') as string,
    });
    const broken = stubApi({ search: vi.fn(() => Promise.reject(new Error('socket hang up'))) });
    expect(await searchBrand(broken, T, B, form({ query: 'x' }))).toEqual({
      status: 'error',
      message: 'ไม่สามารถค้นหาได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    });
  });

  it('rejects tampered ids', async () => {
    expect((await searchBrand(stubApi(), 'x', B, form({ query: 'x' }))).status).toBe('error');
  });
});

describe('approveProfile', () => {
  it('approves the version and refreshes the profile pages', async () => {
    const api = stubApi();
    const outcome = await approveProfile(api, T, B, 3);
    expect(api.approveProfile).toHaveBeenCalledWith(T, B, 3);
    expect(outcome.revalidate).toBe(`/t/${T}/brands/${B}/profiles`);
    expect(outcome.state.status).toBe('success');
  });

  it.each([[0], [-1], [1.5], ['abc']])('rejects version %j', async (version) => {
    const api = stubApi();
    expect((await approveProfile(api, T, B, version)).state.status).toBe('error');
    expect(api.approveProfile).not.toHaveBeenCalled();
  });
});

describe('requestProfileExtraction', () => {
  it('opens the job status page after starting it', async () => {
    const outcome = await requestProfileExtraction(stubApi(), T, B);
    expect(outcome.redirectTo).toBe(`/t/${T}/brands/${B}/profiles/extractions/${X}`);
  });

  it('stays on the page with the reason when the API refuses', async () => {
    const outcome = await requestProfileExtraction(
      stubApi({ requestProfileExtraction: vi.fn(forbidden) }),
      T,
      B,
    );
    expect(outcome.redirectTo).toBeUndefined();
    expect(outcome.state.status).toBe('error');
  });

  it('rejects tampered ids', async () => {
    expect((await requestProfileExtraction(stubApi(), T, 'x')).state.status).toBe('error');
  });
});

describe('decideApproval', () => {
  it.each([
    ['approve', 'อนุมัติแล้ว'],
    ['reject', 'ไม่อนุมัติแล้ว'],
  ])('records %s with the note', async (decision, message) => {
    const api = stubApi();
    const outcome = await decideApproval(api, T, A, form({ decision, note: ' ok ' }));
    expect(api.decideApproval).toHaveBeenCalledWith(T, A, decision, 'ok');
    expect(outcome).toEqual({
      state: { status: 'success', message },
      revalidate: `/t/${T}/approvals`,
    });
  });

  it('omits an empty note', async () => {
    const api = stubApi();
    await decideApproval(api, T, A, form({ decision: 'approve', note: '' }));
    expect(api.decideApproval).toHaveBeenCalledWith(T, A, 'approve', undefined);
  });

  it('requires a decision', async () => {
    const api = stubApi();
    const outcome = await decideApproval(api, T, A, form({ note: 'x' }));
    expect(outcome.state).toMatchObject({ fieldErrors: { decision: 'กรุณาเลือกอนุมัติหรือไม่อนุมัติ' } });
    expect(api.decideApproval).not.toHaveBeenCalled();
  });

  it('rejects a note over 2,000 characters', async () => {
    const outcome = await decideApproval(
      stubApi(),
      T,
      A,
      form({ decision: 'approve', note: 'x'.repeat(2001) }),
    );
    expect(outcome.state).toMatchObject({
      fieldErrors: { note: 'หมายเหตุยาวได้ไม่เกิน 2,000 ตัวอักษร' },
    });
  });

  it('rejects a tampered approval id', async () => {
    expect(
      (await decideApproval(stubApi(), T, 'x', form({ decision: 'approve' }))).state.status,
    ).toBe('error');
  });
});

describe('addConnection', () => {
  it.each([
    [
      'search_console',
      '  sc-domain:example.com ',
      'sc-domain:example.com',
      'เชื่อม Search Console แล้ว',
    ],
    ['ga4', ' 123456789 ', '123456789', 'เชื่อม Google Analytics 4 แล้ว'],
  ] as const)(
    'connects %s with the trimmed account',
    async (provider, property, account, message) => {
      const api = stubApi();
      const outcome = await addConnection(api, T, B, provider, form({ property }));
      expect(api.addConnection).toHaveBeenCalledWith(T, B, provider, account, undefined);
      expect(outcome.revalidate).toBe(`/t/${T}/brands/${B}/data`);
      expect(outcome.state).toMatchObject({
        status: 'success',
        message: expect.stringContaining(message) as string,
      });
    },
  );

  it.each([
    ['search_console', '', 'กรุณากรอก property ของ Search Console'],
    ['search_console', 'example.com', 'ใช้รูปแบบ https://example.com/ หรือ sc-domain:example.com'],
    ['ga4', '', 'กรุณากรอก Property ID ของ GA4'],
    ['ga4', 'G-ABC123', 'ใช้ Property ID ที่เป็นตัวเลข'],
  ] as const)('rejects %s %j on its field', async (provider, property, message) => {
    const api = stubApi();
    expect((await addConnection(api, T, B, provider, form({ property }))).state).toMatchObject({
      fieldErrors: { property: expect.stringContaining(message) as string },
    });
    expect(api.addConnection).not.toHaveBeenCalled();
  });

  it('connects a Meta ad account with its trimmed token, and never echoes the token', async () => {
    const api = stubApi();
    const token = `EAAB${'t'.repeat(60)}`;
    const outcome = await addConnection(
      api,
      T,
      B,
      'meta_ads',
      form({ property: ' act_123 ', accessToken: `  ${token}\n` }),
    );
    expect(api.addConnection).toHaveBeenCalledWith(T, B, 'meta_ads', 'act_123', token);
    expect(outcome.state).toMatchObject({
      status: 'success',
      message: expect.stringContaining('เชื่อม Meta Ads แล้ว') as string,
    });
    expect(JSON.stringify(outcome)).not.toContain(token);
  });

  it.each([
    [{ property: 'act_1', accessToken: '' }, 'accessToken', 'กรุณาวาง access token'],
    [
      { property: 'act_1', accessToken: 'has spaces in the middle of it' },
      'accessToken',
      'token ไม่ถูกรูปแบบ',
    ],
    [{ property: 'act_1' }, 'accessToken', 'กรุณาวาง access token'],
    [{ property: 'act_x', accessToken: `EAAB${'t'.repeat(60)}` }, 'property', 'ใช้เลขบัญชีโฆษณา'],
  ])('rejects Meta form %j on %s without calling the API', async (fields, fieldName, message) => {
    const api = stubApi();
    const outcome = await addConnection(api, T, B, 'meta_ads', form(fields));
    expect(outcome.state).toMatchObject({
      fieldErrors: { [fieldName]: expect.stringContaining(message) as string },
    });
    const secret = (fields as { accessToken?: string }).accessToken ?? '';
    // An empty token is a substring of everything; only a real one could leak.
    expect(secret === '' || !JSON.stringify(outcome).includes(secret)).toBe(true);
    expect(api.addConnection).not.toHaveBeenCalled();
  });

  it('explains an account that is already connected', async () => {
    const api = stubApi({
      addConnection: vi.fn(() => Promise.reject(new ApiProblem(409, 'CONFLICT', undefined))),
    });
    expect((await addConnection(api, T, B, 'ga4', form({ property: '1' }))).state).toMatchObject({
      status: 'error',
      message: expect.stringContaining('มีอยู่แล้ว') as string,
    });
  });

  it.each([
    ['a tampered tenant id', 'x', 'ga4'],
    ['an unknown provider', T, 'tiktok_ads'],
  ])('rejects %s', async (_case, tenantId, provider) => {
    const api = stubApi();
    expect(
      (await addConnection(api, tenantId, B, provider, form({ property: '1' }))).state.status,
    ).toBe('error');
    expect(api.addConnection).not.toHaveBeenCalled();
  });
});

describe('setConnectionStatus', () => {
  it.each([
    ['paused', 'หยุดดึงข้อมูลแล้ว'],
    ['active', 'กลับมาดึงข้อมูลแล้ว'],
  ])('sets %s', async (status, message) => {
    const api = stubApi();
    const outcome = await setConnectionStatus(api, T, B, D, status);
    expect(api.setConnectionStatus).toHaveBeenCalledWith(T, B, D, status);
    expect(outcome.state).toMatchObject({
      status: 'success',
      message: expect.stringContaining(message) as string,
    });
  });

  it.each([['revoked'], ['needs_attention'], [undefined]])('rejects status %j', async (status) => {
    const api = stubApi();
    expect((await setConnectionStatus(api, T, B, D, status)).state.status).toBe('error');
    expect(api.setConnectionStatus).not.toHaveBeenCalled();
  });

  it('rejects a tampered connection id', async () => {
    expect((await setConnectionStatus(stubApi(), T, B, 'x', 'paused')).state.status).toBe('error');
  });
});

describe('setRequirementStatus', () => {
  const KEY = 'media.approved_budget';

  it('records the status with trimmed text and refreshes the readiness page', async () => {
    const api = stubApi();
    const outcome = await setRequirementStatus(
      api,
      T,
      B,
      KEY,
      form({
        status: 'verified',
        owner: 'client',
        note: '  อนุมัติทางอีเมล  ',
        evidenceUrl: ' https://drive.example.com/budget ',
      }),
    );
    expect(api.setRequirementStatus).toHaveBeenCalledWith(T, B, KEY, {
      status: 'verified',
      owner: 'client',
      note: 'อนุมัติทางอีเมล',
      evidenceUrl: 'https://drive.example.com/budget',
    });
    expect(outcome).toEqual({
      state: { status: 'success', message: 'บันทึกสถานะแล้ว' },
      revalidate: `/t/${T}/brands/${B}/readiness`,
    });
  });

  it('leaves out empty text so the API clears it', async () => {
    const api = stubApi();
    await setRequirementStatus(
      api,
      T,
      B,
      KEY,
      form({ status: 'requested', owner: 'agency', note: ' ', evidenceUrl: '' }),
    );
    expect(api.setRequirementStatus).toHaveBeenCalledWith(T, B, KEY, {
      status: 'requested',
      owner: 'agency',
    });
  });

  it('asks for evidence before marking a requirement verified', async () => {
    const api = stubApi();
    const outcome = await setRequirementStatus(
      api,
      T,
      B,
      KEY,
      form({ status: 'verified', owner: 'client', note: '', evidenceUrl: '' }),
    );
    expect(outcome.state).toMatchObject({
      status: 'error',
      fieldErrors: { evidenceUrl: 'สถานะ "ตรวจแล้ว" ต้องมีหมายเหตุหรือลิงก์หลักฐาน' },
    });
    expect(api.setRequirementStatus).not.toHaveBeenCalled();
  });

  it('reports every invalid field', async () => {
    const outcome = await setRequirementStatus(
      stubApi(),
      T,
      B,
      KEY,
      form({ status: 'done', owner: 'vendor', note: 'x'.repeat(1001), evidenceUrl: 'http://a.co' }),
    );
    expect(outcome.state).toMatchObject({
      status: 'error',
      fieldErrors: {
        status: 'กรุณาเลือกสถานะ',
        owner: 'กรุณาเลือกผู้รับผิดชอบ',
        note: 'หมายเหตุยาวได้ไม่เกิน 1,000 ตัวอักษร',
        evidenceUrl: 'ลิงก์หลักฐานต้องขึ้นต้นด้วย https://',
      },
    });
  });

  it('shows the API refusal in Thai', async () => {
    const api = stubApi({ setRequirementStatus: vi.fn(forbidden) });
    const outcome = await setRequirementStatus(
      api,
      T,
      B,
      KEY,
      form({ status: 'requested', owner: 'client', note: '', evidenceUrl: '' }),
    );
    expect(outcome.state.status).toBe('error');
  });

  it.each([
    ['tenant', 'x', B, KEY],
    ['brand', T, 'x', KEY],
    ['key', T, B, 'Media.Budget'],
    ['key', T, B, undefined],
  ])('rejects a tampered %s', async (_what, tenant, brand, key) => {
    const api = stubApi();
    const outcome = await setRequirementStatus(
      api,
      tenant,
      brand,
      key,
      form({ status: 'requested', owner: 'client', note: '', evidenceUrl: '' }),
    );
    expect(outcome.state.status).toBe('error');
    expect(api.setRequirementStatus).not.toHaveBeenCalled();
  });
});

describe('acknowledgeAnomaly', () => {
  it('acknowledges the anomaly and refreshes the report page', async () => {
    const api = stubApi();
    const outcome = await acknowledgeAnomaly(api, T, B, D);
    expect(api.acknowledgeAnomaly).toHaveBeenCalledWith(T, B, D);
    expect(outcome).toEqual({
      state: { status: 'success', message: 'รับทราบแล้ว' },
      revalidate: `/t/${T}/brands/${B}/reports`,
    });
  });

  it('explains a refusal in Thai', async () => {
    const api = stubApi({ acknowledgeAnomaly: vi.fn(forbidden) });
    const outcome = await acknowledgeAnomaly(api, T, B, D);
    expect(outcome.state.status).toBe('error');
  });

  it('rejects a tampered anomaly id', async () => {
    const api = stubApi();
    expect((await acknowledgeAnomaly(api, T, B, '../x')).state.status).toBe('error');
    expect(api.acknowledgeAnomaly).not.toHaveBeenCalled();
  });
});
