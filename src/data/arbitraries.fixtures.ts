import {
  boolean,
  constant,
  constantFrom,
  integer,
  oneof,
  option,
  record,
  type Arbitrary,
} from 'fast-check';

import { LINEAR_OUTCOMES } from '@/data/enums';
import type { EngineInfo } from '@/domain/types';

const nullable = <T>(arb: Arbitrary<T>) => option(arb, { nil: null });

export const engineInfoArb: Arbitrary<EngineInfo> = oneof(
  constant<EngineInfo>({ mode: 'range' }),
  constant<EngineInfo>({ mode: 'free' }),
  record(
    {
      mode: constant('linear' as const),
      fails: integer({ min: 0, max: 50 }),
      lastOutcome: nullable(constantFrom(...LINEAR_OUTCOMES)),
    },
    { noNullPrototype: true },
  ),
  record(
    {
      mode: constant('wave' as const),
      cycle: integer({ min: 0, max: 20 }),
      week: integer({ min: 0, max: 20 }),
      weeksCount: integer({ min: 0, max: 20 }),
      deload: boolean(),
      invalidWeeks: boolean(),
    },
    { noNullPrototype: true },
  ),
);
