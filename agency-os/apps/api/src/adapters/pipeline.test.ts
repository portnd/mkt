import { AppError, err, ok, type TenantId } from '@agency-os/kernel';
import type { BrandId, Contact, OutreachDraft, Proposal } from '@agency-os/pipeline';
import { describe, expect, it } from 'vitest';
import {
  createBrandDirectory,
  createOfferCatalog,
  toAccountDto,
  toContactDto,
  toOutreachDto,
  toProposalDto,
  toSettingsDto,
} from './pipeline.js';

const T = new Date('2026-12-02T03:00:00.000Z');
const ref = {
  tenantId: '00000000-0000-7000-8000-00000000000a' as TenantId,
  brandId: '00000000-0000-7000-8000-0000000000b1' as BrandId,
};

describe('pipeline DTOs', () => {
  it('leaves empty optional fields out and copies the lists', () => {
    expect(
      toSettingsDto({
        configured: false,
        icp: { industries: [], sizeBands: [], regions: [], roles: [], notes: null },
        stageProbabilities: { lead: 10, contacted: 20, proposal_sent: 50, negotiating: 70 },
      }),
    ).toEqual({
      configured: false,
      icp: { industries: [], sizeBands: [], regions: [], roles: [] },
      stageProbabilities: { lead: 10, contacted: 20, proposal_sent: 50, negotiating: 70 },
    });
    expect(
      toAccountDto({
        id: 'a' as never,
        brandId: ref.brandId,
        name: 'A',
        website: null,
        industry: 'Tech',
        sizeBand: null,
        region: null,
        fitScore: 0,
        fitReason: 'r',
        status: 'prospect',
        source: 'referral',
        sourceNote: null,
        createdAt: T,
        updatedAt: T,
      }),
    ).toEqual({
      id: 'a',
      name: 'A',
      industry: 'Tech',
      fitScore: 0,
      fitReason: 'r',
      status: 'prospect',
      source: 'referral',
      createdAt: T.toISOString(),
      updatedAt: T.toISOString(),
    });
  });

  it('shows the opt-out time of a contact', () => {
    const contact: Contact = {
      id: 'c' as never,
      brandId: ref.brandId,
      accountId: 'a' as never,
      fullName: 'คุณสมหญิง',
      role: null,
      email: null,
      phone: '+66 2 123 4567',
      source: 'event',
      sourceNote: null,
      optedOut: true,
      optedOutAt: T,
      createdAt: T,
      updatedAt: T,
    };
    expect(toContactDto(contact)).toEqual({
      id: 'c',
      accountId: 'a',
      fullName: 'คุณสมหญิง',
      phone: '+66 2 123 4567',
      source: 'event',
      optedOut: true,
      optedOutAt: T.toISOString(),
      createdAt: T.toISOString(),
    });
  });

  const review = {
    approvalId: 'ap',
    decidedBy: 'u1',
    decidedAt: T,
    decisionNote: 'ok',
    sentBy: 'u2',
    sentAt: T,
    createdBy: { type: 'user' as const, id: 'u0' },
    createdAt: T,
    updatedAt: T,
  };
  const reviewDto = {
    approvalId: 'ap',
    decidedBy: 'u1',
    decidedAt: T.toISOString(),
    decisionNote: 'ok',
    sentBy: 'u2',
    sentAt: T.toISOString(),
    createdBy: { type: 'user', id: 'u0' },
    createdAt: T.toISOString(),
    updatedAt: T.toISOString(),
  };

  it('maps a sent draft with its decision', () => {
    const draft: OutreachDraft = {
      id: 'd' as never,
      brandId: ref.brandId,
      accountId: 'a' as never,
      contactId: 'c' as never,
      dealId: 'deal' as never,
      channel: 'email',
      subject: 's',
      body: 'b',
      status: 'sent',
      ...review,
    };
    expect(toOutreachDto(draft)).toEqual({
      id: 'd',
      accountId: 'a',
      contactId: 'c',
      dealId: 'deal',
      channel: 'email',
      subject: 's',
      body: 'b',
      status: 'sent',
      ...reviewDto,
    });
  });

  it('maps a proposal with its lines and outcome', () => {
    const proposal: Proposal = {
      id: 'p' as never,
      brandId: ref.brandId,
      dealId: 'deal' as never,
      title: 't',
      currency: 'THB',
      lines: [{ description: 'x', quantity: 1, unitPriceMinor: 100, lineTotalMinor: 100 }],
      subtotalMinor: 100,
      discountMinor: 0,
      vatRateBp: 700,
      vatMinor: 7,
      totalMinor: 107,
      validUntil: '2026-12-31',
      bodyMarkdown: 'b',
      status: 'accepted',
      outcomeAt: T,
      ...review,
    };
    expect(toProposalDto(proposal)).toMatchObject({
      lines: [{ description: 'x', quantity: 1, unitPriceMinor: 100, lineTotalMinor: 100 }],
      outcomeAt: T.toISOString(),
      ...reviewDto,
    });
  });
});

describe('ports onto Brand Brain', () => {
  it('knows a brand exists when Brand Brain finds it', async () => {
    const found = createBrandDirectory({
      getBrand: () =>
        Promise.resolve(
          ok({
            id: ref.brandId,
            tenantId: ref.tenantId,
            name: 'B',
            businessModel: null,
            claimPacks: [],
            tools: [],
            reportChannels: [],
            createdAt: T,
          }),
        ),
    });
    const missing = createBrandDirectory({
      getBrand: () => Promise.resolve(err(new AppError('NOT_FOUND', 'Brand not found'))),
    });
    expect(await found.exists(ref)).toBe(true);
    expect(await missing.exists(ref)).toBe(false);
  });

  it('lists the offer names of the approved profile, or null without one', async () => {
    const approved = createOfferCatalog({
      getApprovedProfile: () =>
        Promise.resolve(
          ok({
            id: 'profile-2' as never,
            tenantId: ref.tenantId,
            brandId: ref.brandId,
            version: 2,
            status: 'approved',
            createdBy: { type: 'user', id: 'u' },
            createdAt: T,
            profile: {
              identity: { name: 'B', positioning: 'p' },
              voice: {
                traits: [],
                formality: 'friendly',
                preferredTerms: [],
                avoidTerms: [],
                languages: ['th'],
              },
              offers: [
                {
                  name: 'Corporate workshop',
                  audience: 'b2b',
                  description: 'd',
                  price: { amountMinor: 1, currency: 'THB', unit: 'session' },
                },
              ],
              audiences: [],
              serviceAreas: [],
              guardrails: { prohibitedClaims: [], requiredDisclaimers: [] },
            },
          }),
        ),
    });
    const none = createOfferCatalog({
      getApprovedProfile: () => Promise.resolve(err(new AppError('NOT_FOUND', 'none'))),
    });
    expect(await approved.offerNames(ref)).toEqual(['Corporate workshop']);
    expect(await none.offerNames(ref)).toBeNull();
  });
});
