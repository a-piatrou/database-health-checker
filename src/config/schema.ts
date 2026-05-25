import { z } from 'zod'

const severitySchema = z.enum(['critical', 'warning', 'info', 'passed'])

const customAssertionSchema = z.object({
  name: z.string().min(1),
  query: z.string().min(1),
  expect: z.unknown(),
  severity: severitySchema.optional(),
})

const outputSchema = z.object({
  format: z.enum(['html', 'json', 'both']).optional().default('html'),
  dir: z.string().optional().default('./reports'),
})

const baselinesSchema = z.object({
  schema: z.string().optional(),
  distribution: z.string().optional(),
  cardinality: z.string().optional(),
  warnThreshold: z.number().min(0).max(1).optional(),
  criticalThreshold: z.number().min(0).max(1).optional(),
})

export const dbTestConfigSchema = z.object({
  provider: z.enum(['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql']),
  connectionString: z.string().min(1),
  transport: z.enum(['cli', 'mcp']).optional().default('cli'),
  skills: z.array(z.string()).optional(),
  assertions: z.array(customAssertionSchema).optional(),
  output: outputSchema.optional().default({}),
  baseline: z.string().optional(),
  baselines: baselinesSchema.optional(),
  maxIterations: z.number().int().min(1).max(100).optional().default(50),
  model: z.string().optional(),
  parallel: z.boolean().optional().default(false),
  concurrency: z.number().int().min(1).max(64).optional(),
})

export type DBTestConfigInput = z.input<typeof dbTestConfigSchema>
export type DBTestConfigParsed = z.output<typeof dbTestConfigSchema>
