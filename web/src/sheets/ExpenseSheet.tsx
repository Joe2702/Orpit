import { TxnComposer } from '../TxnComposer';

// Logging money from a sheet (the + button, the empty Money screen): the same
// composer as the full-screen Add transaction, so the task looks the same
// wherever it starts (audit VIS-03). Saving closes the sheet.
export function ExpenseSheet() {
  return (
    <div style={{ padding: '4px 20px 28px' }}>
      <TxnComposer inSheet />
    </div>
  );
}
