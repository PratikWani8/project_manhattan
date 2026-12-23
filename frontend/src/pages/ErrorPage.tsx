import React from 'react';
import { ErrorKind, ErrorView } from '../components/ErrorView';

export function ErrorPage({ kind }: { kind: ErrorKind }) {
  return <ErrorView kind={kind} />;
}
