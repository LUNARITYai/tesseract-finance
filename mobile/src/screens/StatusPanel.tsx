export interface PanelAction {
  label: string;
  onTap: () => void;
}

/** A full-screen message with actions: the loading, failure and empty states. Without a message, "Loading…". */
export function StatusPanel({ message, actions = [] }: { message?: string; actions?: PanelAction[] }) {
  if (message === undefined) {
    return (
      <view className="flex items-center justify-center w-full h-full bg-white">
        <text className="text-gray-500">Loading…</text>
      </view>
    );
  }
  return (
    <view className="flex flex-col items-center justify-center w-full h-full p-6 bg-white">
      <text className="text-lg font-semibold text-gray-900">{message}</text>
      {actions.map((action) => (
        <view key={action.label} className="px-4 py-2 mt-4 bg-blue-600 rounded" bindtap={action.onTap}>
          <text className="text-white">{action.label}</text>
        </view>
      ))}
    </view>
  );
}
