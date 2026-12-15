[[#grpc]]
import type { PingResponse } from '@/gen/[[protoModule]]_pb';
[[/grpc]]
[[^grpc]]
import type { components } from './schema';

type PingResponse = components['schemas']['PingResponse'];
[[/grpc]]

export type PingResult =
  | { status: 'connected'; data: PingResponse }
  | { status: 'unauthorized' | 'forbidden' | 'timeout' | 'unavailable' | 'invalid' };
