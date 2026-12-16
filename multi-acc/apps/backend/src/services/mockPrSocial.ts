import {
  PrSocialAccountConfirmResponse,
  PrSocialAccountItem,
  PrSocialAccountLimitsResponse,
  PrSocialAccountsAddResponse,
  PrSocialAccountsListResponse,
  PrSocialAccountsUnlinkResponse,
  PrSocialActionSimpleResponse,
  PrSocialCheckResponse,
  PrSocialGetOrdersResponse,
  PrSocialHealthResponse,
  PrSocialReportItemInput,
  PrSocialReportResponse,
  PrSocialService,
  PrSocialServiceItem,
  PrSocialSingleOrderResponse,
} from '@pr-worker/shared';

export const MOCK_OFFICIAL_SERVICES: PrSocialServiceItem[] = [
  {
    service_id: 101,
    name: 'Instagram Likes (API)',
    platform: 'instagram',
    action: 'like',
    reward: 0.0005,
    available: 420,
    delay: 4,
  },
  {
    service_id: 102,
    name: 'Instagram Follows (API)',
    platform: 'instagram',
    action: 'follow',
    reward: 0.0014,
    available: 185,
    delay: 12,
  },
];

export const MOCK_SERVICES: PrSocialService[] = MOCK_OFFICIAL_SERVICES.map((item) => ({
  id: `prs_${item.service_id}`,
  remoteServiceId: item.service_id,
  name: item.name,
  slug: `${item.platform}-${item.action}-${item.service_id}`,
  description: `Official PR.Social API v1 ${item.platform} ${item.action} ($${item.reward.toFixed(4)} / action)`,
  platform: item.platform,
  actionType: item.action,
  reward: item.reward,
  available: item.available,
  delaySeconds: item.delay,
  requirements: {
    accountRequired: true,
    cooldownSeconds: item.delay,
    supportedPlatforms: [item.platform],
  },
  enabled: true,
}));

export class MockPrSocialServer {
  private static linkedAccounts = new Map<string, PrSocialAccountItem>();
  private static nextOrderId = 900100;
  private static activeOrders = new Map<
    number,
    { order_id: number; service_id: number; account: string; reward: number; url: string }
  >();

  static async health(): Promise<PrSocialHealthResponse> {
    await new Promise((resolve) => setTimeout(resolve, 40));
    return {
      ok: true,
      service: 'prsocial-worker-api-mock',
      version: 'v1.0.0',
      redis: 'ok',
      status: 'ok',
    };
  }

  static async ping() {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return {
      ok: true,
      status: 'ok',
      version: 'v1.0.0',
      authenticated: true,
      user: {
        id: 'usr_mock_worker',
        name: 'PR.Social API Simulator',
        tier: 'Public API v1 (500 IG Accounts)',
        features: ['instagram_likes', 'instagram_follows', 'batch_getOrders', 'batch_report'],
      },
      serverTime: new Date().toISOString(),
    };
  }

  static async getOfficialServices(): Promise<{ services: PrSocialServiceItem[] }> {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { services: MOCK_OFFICIAL_SERVICES };
  }

  static async getServices() {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return {
      success: true,
      data: MOCK_SERVICES,
    };
  }

  static async addAccounts(
    platform: string,
    usernames: Array<string | { username: string; country?: string }>
  ): Promise<PrSocialAccountsAddResponse> {
    await new Promise((resolve) => setTimeout(resolve, 60));
    const added: string[] = [];
    const already_yours: string[] = [];
    const invalid: string[] = [];

    for (const entry of usernames) {
      const raw = typeof entry === 'string' ? entry : entry.username;
      const clean = raw.replace(/^@/, '').trim().toLowerCase();
      if (!clean || clean.includes(' ')) {
        invalid.push(raw);
        continue;
      }
      const key = `${platform}:${clean}`;
      if (this.linkedAccounts.has(key)) {
        const existing = this.linkedAccounts.get(key)!;
        existing.status = 'active';
        already_yours.push(clean);
      } else {
        this.linkedAccounts.set(key, {
          id: Math.floor(Math.random() * 100000) + 1000,
          platform,
          username: clean,
          status: 'active',
          check_status: 'passed',
          checked_at: new Date().toISOString(),
          followers: 120,
          posts: 14,
          tasks_completed: 0,
          linked_at: new Date().toISOString(),
        });
        added.push(clean);
      }
    }

    return {
      ok: true,
      platform,
      max_accounts: 500,
      check_mode: 'auto',
      check_queued: 0,
      added,
      reactivated: [],
      already_yours,
      taken: [],
      invalid,
      limit_reached: [],
      total_active: Array.from(this.linkedAccounts.values()).filter((a) => a.status === 'active').length,
    };
  }

  static async listAccounts(platform?: string): Promise<PrSocialAccountsListResponse> {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const accounts = Array.from(this.linkedAccounts.values()).filter(
      (a) => !platform || a.platform === platform
    );
    return {
      ok: true,
      total: accounts.length,
      page: 1,
      limit: 500,
      accounts,
    };
  }

  static async unlinkAccounts(
    platform: string,
    usernames: string[]
  ): Promise<PrSocialAccountsUnlinkResponse> {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const unlinked: string[] = [];
    const not_found: string[] = [];

    for (const raw of usernames) {
      const clean = raw.replace(/^@/, '').trim().toLowerCase();
      const key = `${platform}:${clean}`;
      const existing = this.linkedAccounts.get(key);
      if (existing) {
        existing.status = 'unlinked';
        unlinked.push(clean);
      } else {
        not_found.push(clean);
      }
    }

    return { ok: true, platform, unlinked, not_found };
  }

  static async getAccountConfirm(usernames?: string[]): Promise<PrSocialAccountConfirmResponse> {
    await new Promise((resolve) => setTimeout(resolve, 40));
    const list =
      usernames && usernames.length > 0
        ? usernames.map((u) => u.replace(/^@/, '').toLowerCase())
        : Array.from(this.linkedAccounts.values()).map((a) => a.username);

    return {
      required: list.length > 0,
      accounts: list.map((username) => ({
        username,
        state: 'confirmed',
        how: 'like_task',
        confirmed_at: new Date().toISOString(),
      })),
      not_linked: [],
    };
  }

  static async getAccountLimits(usernames?: string[]): Promise<PrSocialAccountLimitsResponse> {
    await new Promise((resolve) => setTimeout(resolve, 40));
    const list =
      usernames && usernames.length > 0
        ? usernames.map((u) => u.replace(/^@/, '').toLowerCase())
        : Array.from(this.linkedAccounts.values()).map((a) => a.username);

    return {
      limited: true,
      accounts: list.map((username) => ({
        username,
        like: { hour: { used: 0, cap: 30 }, day: { used: 0, cap: 200 }, wait: 0 },
        follow: { hour: { used: 0, cap: 20 }, day: { used: 0, cap: 150 }, wait: 0 },
      })),
      not_linked: [],
    };
  }

  static async getOrders(serviceId: number, count: number): Promise<PrSocialGetOrdersResponse> {
    await new Promise((resolve) => setTimeout(resolve, 60));
    const svc =
      MOCK_OFFICIAL_SERVICES.find((s) => s.service_id === serviceId) || MOCK_OFFICIAL_SERVICES[0];
    const active = Array.from(this.linkedAccounts.values()).filter((a) => a.status === 'active');

    if (active.length === 0) {
      return {
        ok: true,
        issued: 0,
        ttl: 600,
        service_id: svc.service_id,
        platform: svc.platform,
        action: svc.action,
        orders: [],
      };
    }

    const take = Math.min(count, active.length);
    const orders = active.slice(0, take).map((acc) => {
      const orderId = this.nextOrderId++;
      const url =
        svc.action === 'like'
          ? `https://www.instagram.com/p/MockPost_${orderId}/`
          : `https://www.instagram.com/mock_target_${orderId}/`;
      this.activeOrders.set(orderId, {
        order_id: orderId,
        service_id: svc.service_id,
        account: acc.username,
        reward: svc.reward,
        url,
      });
      return {
        order_id: orderId,
        url,
        account: acc.username,
        reward: svc.reward,
      };
    });

    return {
      ok: true,
      issued: orders.length,
      ttl: 600,
      service_id: svc.service_id,
      platform: svc.platform,
      action: svc.action,
      orders,
    };
  }

  static async reportOrders(reports: PrSocialReportItemInput[]): Promise<PrSocialReportResponse> {
    await new Promise((resolve) => setTimeout(resolve, 60));
    let settled = 0;
    const results = reports.map((item) => {
      const existing = this.activeOrders.get(item.order_id);
      if (existing) {
        this.activeOrders.delete(item.order_id);
      }
      settled++;
      return {
        order_id: item.order_id,
        account: item.account,
        ok: true,
        reward: existing?.reward ?? 0.001,
        status: 'on_check' as const,
      };
    });

    return { ok: true, settled, results };
  }

  static async getOrderSingle(
    serviceId: number,
    accountIdentity: string
  ): Promise<PrSocialSingleOrderResponse> {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const svc =
      MOCK_OFFICIAL_SERVICES.find((s) => s.service_id === serviceId) || MOCK_OFFICIAL_SERVICES[0];
    const orderId = this.nextOrderId++;
    const clean = accountIdentity.replace(/^@/, '').toLowerCase();
    const url =
      svc.action === 'like'
        ? `https://www.instagram.com/p/MockPost_${orderId}/`
        : `https://www.instagram.com/mock_target_${orderId}/`;
    this.activeOrders.set(orderId, {
      order_id: orderId,
      service_id: svc.service_id,
      account: clean,
      reward: svc.reward,
      url,
    });
    return {
      response: {
        id: orderId,
        url,
        service_id: svc.service_id,
        platform: svc.platform,
        action: svc.action,
        reward: svc.reward,
        retry_after: svc.delay,
      },
    };
  }

  static async checkOrderSingle(
    orderId: number,
    _accountIdentity: string
  ): Promise<PrSocialCheckResponse> {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const existing = this.activeOrders.get(orderId);
    if (existing) this.activeOrders.delete(orderId);
    return {
      ok: true,
      reward: existing?.reward ?? 0.001,
      status: 'on_check',
    };
  }

  static async ignoreOrder(orderId: number): Promise<PrSocialActionSimpleResponse> {
    this.activeOrders.delete(orderId);
    return { ok: true };
  }

  static async cancelOrder(orderId: number): Promise<PrSocialActionSimpleResponse> {
    this.activeOrders.delete(orderId);
    return { ok: true };
  }

  static async verifyAccount(username: string, platform: string) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const isMockValid = username.length >= 3 && !username.includes('invalid');
    return {
      success: isMockValid,
      verified: isMockValid,
      username,
      platform,
      checkedAt: new Date().toISOString(),
    };
  }
}
