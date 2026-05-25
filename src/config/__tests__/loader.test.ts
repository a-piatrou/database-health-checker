import { describe, expect, it, vi } from 'vitest'

// Mock the fs/promises and url modules for loader testing
vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
}))

describe('config loader', () => {
  it('should validate a valid config', async () => {
    const { dbTestConfigSchema } = await import('../schema.js')

    const validConfig = {
      provider: 'postgres',
      connectionString: 'postgresql://localhost/test',
      skills: ['fk-violations'],
      assertions: [{ name: 'test', query: 'SELECT 1', expect: 1 }],
      output: { format: 'html', dir: './reports' },
      maxIterations: 50,
    }

    const result = dbTestConfigSchema.safeParse(validConfig)
    expect(result.success).toBe(true)
  })

  it('should reject invalid provider', async () => {
    const { dbTestConfigSchema } = await import('../schema.js')

    const invalid = {
      provider: 'oracle',
      connectionString: 'test',
    }

    const result = dbTestConfigSchema.safeParse(invalid)
    expect(result.success).toBe(false)
  })

  it('should reject empty connection string', async () => {
    const { dbTestConfigSchema } = await import('../schema.js')

    const invalid = {
      provider: 'postgres',
      connectionString: '',
    }

    const result = dbTestConfigSchema.safeParse(invalid)
    expect(result.success).toBe(false)
  })

  it('should apply defaults', async () => {
    const { dbTestConfigSchema } = await import('../schema.js')

    const minimal = {
      provider: 'postgres',
      connectionString: 'postgresql://localhost/test',
    }

    const result = dbTestConfigSchema.parse(minimal)
    expect(result.maxIterations).toBe(50)
    expect(result.output.format).toBe('html')
    expect(result.output.dir).toBe('./reports')
  })
})
