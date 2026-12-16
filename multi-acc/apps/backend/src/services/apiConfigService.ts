import prisma from '../db';
import { config } from '../config';
import { PrSocialClient } from './prSocialClient';
import { ApiConfigResponse, ApiTestResult, PR_SOCIAL_API_BASE_URL } from '@pr-worker/shared';

function parseMockFlag(metadata?: string | null): boolean | undefined {
  if (!metadata) return undefined;
  try {
    const parsed = JSON.parse(metadata) as { mockMode?: boolean };
    return typeof parsed.mockMode === 'boolean' ? parsed.mockMode : undefined;
  } catch {
    return undefined;
  }
}

function resolveEffectiveToken(dbToken?: string | null, envToken?: string | null): string {
  const dbClean = (dbToken || '').trim();
  const envClean = (envToken || '').trim();
  if (dbClean && (dbClean.startsWith('prsa_') || !envClean.startsWith('prsa_'))) {
    return dbClean;
  }
  return envClean || dbClean;
}

export class ApiConfigService {
  private static clientInstance: PrSocialClient | null = null;

  public static async getClient(): Promise<PrSocialClient> {
    if (!this.clientInstance) {
      const dbConfig = await prisma.apiConfiguration.findFirst({
        where: { name: 'default' },
      });

      const baseUrl = dbConfig?.baseUrl || config.prSocial.baseUrl || PR_SOCIAL_API_BASE_URL;
      const token = resolveEffectiveToken(dbConfig?.token, config.prSocial.token);
      const dbMockMode = parseMockFlag(dbConfig?.metadata);

      // Explicit DB config takes precedence over .env MOCK_MODE once the user saves configuration
      const mockMode =
        dbMockMode !== undefined
          ? dbMockMode
          : Boolean(config.mockMode && !token);

      this.clientInstance = new PrSocialClient({
        baseUrl,
        token: token || undefined,
        mockMode,
      });
    }

    return this.clientInstance;
  }

  public static maskToken(token?: string | null): string | undefined {
    if (!token) return undefined;
    if (token.length <= 10) return '••••••••';
    return `${token.slice(0, 6)}••••••••${token.slice(-4)}`;
  }

  public static async getConfig(): Promise<ApiConfigResponse> {
    const dbConfig = await prisma.apiConfiguration.findFirst({
      where: { name: 'default' },
    });

    const client = await this.getClient();
    const effectiveToken = resolveEffectiveToken(dbConfig?.token, config.prSocial.token);

    return {
      id: dbConfig?.id,
      name: 'default',
      baseUrl: dbConfig?.baseUrl || config.prSocial.baseUrl || PR_SOCIAL_API_BASE_URL,
      hasToken: Boolean(effectiveToken),
      maskedToken: this.maskToken(effectiveToken),
      enabled: dbConfig?.enabled ?? true,
      mockMode: client.mockMode,
      updatedAt: dbConfig?.updatedAt?.toISOString(),
    };
  }

  public static async saveConfig(data: {
    baseUrl: string;
    token?: string;
    enabled?: boolean;
    mockMode?: boolean;
  }): Promise<ApiConfigResponse> {
    const existing = await prisma.apiConfiguration.findFirst({
      where: { name: 'default' },
    });

    const tokenToStore = data.token !== undefined && data.token.trim() !== ''
      ? data.token.trim()
      : existing?.token || '';

    const resolvedMockMode = data.mockMode ?? (tokenToStore ? false : false);

    const saved = await prisma.apiConfiguration.upsert({
      where: { name: 'default' },
      create: {
        name: 'default',
        baseUrl: data.baseUrl || PR_SOCIAL_API_BASE_URL,
        token: tokenToStore,
        enabled: data.enabled ?? true,
        metadata: JSON.stringify({ mockMode: resolvedMockMode }),
      },
      update: {
        baseUrl: data.baseUrl || PR_SOCIAL_API_BASE_URL,
        ...(data.token && data.token.trim() ? { token: tokenToStore } : {}),
        enabled: data.enabled ?? true,
        metadata: JSON.stringify({ mockMode: resolvedMockMode }),
      },
    });

    const client = await this.getClient();
    client.updateConfig(saved.baseUrl, saved.token || undefined, resolvedMockMode);

    await prisma.activityLog.create({
      data: {
        level: 'INFO',
        source: 'api',
        message: `Konfigurasi API diperbarui (BaseURL: ${saved.baseUrl}, MockMode: ${resolvedMockMode})`,
      },
    });

    return {
      id: saved.id,
      name: saved.name,
      baseUrl: saved.baseUrl,
      hasToken: Boolean(saved.token),
      maskedToken: this.maskToken(saved.token),
      enabled: saved.enabled,
      mockMode: resolvedMockMode,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  public static async testConnection(override?: {
    baseUrl?: string;
    token?: string;
    mockMode?: boolean;
  }): Promise<ApiTestResult> {
    let testClient: PrSocialClient;

    if (override?.baseUrl || override?.token || typeof override?.mockMode === 'boolean') {
      const current = await this.getClient();
      const hasTokenOverride = Boolean(override?.token?.trim());
      const useMock =
        typeof override?.mockMode === 'boolean'
          ? override.mockMode
          : hasTokenOverride
          ? false
          : current.mockMode;

      testClient = new PrSocialClient({
        baseUrl: override.baseUrl || current.baseUrl,
        token: override.token?.trim() || undefined,
        mockMode: useMock,
      });

      // Fall back to saved DB token if only baseUrl or mockMode was overridden
      if (!override.token?.trim()) {
        const dbConfig = await prisma.apiConfiguration.findFirst({ where: { name: 'default' } });
        const savedToken = dbConfig?.token || config.prSocial.token;
        if (savedToken) {
          testClient.updateConfig(testClient.baseUrl, savedToken, useMock);
        }
      }
    } else {
      testClient = await this.getClient();
    }

    const result = await testClient.testConnection();

    await prisma.activityLog.create({
      data: {
        level: result.success ? 'INFO' : 'WARN',
        source: 'api',
        message: `Uji Koneksi API: ${result.message} (${result.latencyMs}ms)`,
        metadata: JSON.stringify(result.details || {}),
      },
    });

    return result;
  }
}
