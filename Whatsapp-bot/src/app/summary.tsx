import React from 'react';
import { ScreenFrame } from '@/screen-frame';
import { SummaryScreen } from '@/screens/SummaryScreen';
import { useResponder } from '@/responder-context';

export default function Summary() {
  const { toast } = useResponder();
  return <ScreenFrame title="Summary">{(_status, client) => <SummaryScreen client={client} toast={toast} />}</ScreenFrame>;
}
