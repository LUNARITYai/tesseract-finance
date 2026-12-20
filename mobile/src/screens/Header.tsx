export function Header({ title, onBack, backLabel }: { title: string; onBack: () => void; backLabel: string }) {
  return (
    <view className="flex flex-row items-center justify-between px-4 py-3 border-b border-gray-200">
      <text className="text-xl font-semibold text-gray-900">{title}</text>
      <view className="px-3 py-1" bindtap={onBack}>
        <text className="text-blue-600">{backLabel}</text>
      </view>
    </view>
  );
}
