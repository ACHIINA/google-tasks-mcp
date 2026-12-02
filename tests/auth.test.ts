import { describe, it, expect, beforeEach } from 'vitest';
import { AuthManager } from '../src/auth';
import type { Env } from '../src/types';

describe('AuthManager', () => {
  let mockEnv: Env;
  let authManager: AuthManager;

  beforeEach(() => {
    mockEnv = {
      API_TOKENS: 'token1,token2,client1:secret123,client2:secret456',
      ALLOWED_EMAILS: 'user@example.com,admin@example.com',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      COOKIE_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
      TOKENS: {} as KVNamespace,
    };
    authManager = new AuthManager(mockEnv);
  });

  describe('parseApiTokens', () => {
    it('should parse comma-separated tokens', () => {
      const tokens = authManager.parseApiTokens();
      expect(tokens.size).toBe(4);
      expect(tokens.has('token1')).toBe(true);
      expect(tokens.has('token2')).toBe(true);
      expect(tokens.has('secret123')).toBe(true);
      expect(tokens.has('secret456')).toBe(true);
    });

    it('should handle named tokens', () => {
      const tokens = authManager.parseApiTokens();
      expect(tokens.get('secret123')).toBe('client1');
      expect(tokens.get('secret456')).toBe('client2');
    });

    it('should handle empty token list', () => {
      mockEnv.API_TOKENS = '';
      authManager = new AuthManager(mockEnv);
      const tokens = authManager.parseApiTokens();
      expect(tokens.size).toBe(0);
    });
  });

  describe('constantTimeCompare', () => {
    it('should return true for identical strings', () => {
      expect(authManager.constantTimeCompare('secret123', 'secret123')).toBe(true);
    });

    it('should return false for different strings of same length', () => {
      expect(authManager.constantTimeCompare('secret123', 'secret124')).toBe(false);
    });

    it('should return false for different length strings', () => {
      expect(authManager.constantTimeCompare('secret123', 'secret')).toBe(false);
      expect(authManager.constantTimeCompare('secret', 'secret123')).toBe(false);
    });

    it('should return false for empty vs non-empty', () => {
      expect(authManager.constantTimeCompare('', 'secret')).toBe(false);
      expect(authManager.constantTimeCompare('secret', '')).toBe(false);
    });
  });

  describe('validateBearerToken', () => {
    it('should validate correct bearer token', () => {
      expect(authManager.validateBearerToken('Bearer token1')).toBe(true);
      expect(authManager.validateBearerToken('Bearer secret123')).toBe(true);
    });

    it('should reject invalid bearer token', () => {
      expect(authManager.validateBearerToken('Bearer invalid')).toBe(false);
    });

    it('should reject missing Authorization header', () => {
      expect(authManager.validateBearerToken(null)).toBe(false);
    });

    it('should reject malformed Authorization header', () => {
      expect(authManager.validateBearerToken('token1')).toBe(false);
      expect(authManager.validateBearerToken('Basic token1')).toBe(false);
    });

    it('should handle whitespace correctly', () => {
      expect(authManager.validateBearerToken('Bearer  token1')).toBe(false);
      expect(authManager.validateBearerToken('Bearer token1 ')).toBe(false);
    });
  });

  describe('sanitizeForLogging', () => {
    it('should redact bearer tokens', () => {
      const input = 'Authorization: Bearer secret123';
      const output = authManager.sanitizeForLogging(input);
      expect(output).toBe('Authorization: Bearer [REDACTED]');
      expect(output).not.toContain('secret123');
    });

    it('should handle multiple bearer tokens', () => {
      const input = 'Bearer token1 and Bearer token2';
      const output = authManager.sanitizeForLogging(input);
      expect(output).toBe('Bearer [REDACTED] and Bearer [REDACTED]');
    });

    it('should be case insensitive', () => {
      const input = 'bearer secret123';
      const output = authManager.sanitizeForLogging(input);
      expect(output).toBe('Bearer [REDACTED]');
    });
  });
});
