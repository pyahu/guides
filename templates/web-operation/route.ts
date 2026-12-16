import { operation } from '@/server/operation';
import { ping } from '@verticals/[[name]]/api/client';

export const POST = operation('[[name]]', ping);
