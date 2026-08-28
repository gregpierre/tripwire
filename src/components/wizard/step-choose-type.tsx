import { TokenTypeCard } from "@/components/wizard/token-type-card";
import { TOKEN_TYPE_META } from "@/lib/token-display";
import type { TokenType } from "@/lib/api/types";

const TOKEN_TYPE_DESCRIPTIONS: Record<TokenType, string> = {
  "aws-access-key": "A fake AWS credential — fires when an attacker tries to use it.",
  "database-row": "A fake customer or admin record — fires when it's read from your database.",
  "decoy-file": "A fake passwords.txt, SSH key, or export — fires when it's opened.",
  "api-endpoint": "A fake internal API route — fires when it's called.",
};

const TOKEN_TYPES = Object.keys(TOKEN_TYPE_META) as TokenType[];

interface StepChooseTypeProps {
  selected: TokenType | null;
  onSelect: (type: TokenType) => void;
}

export function StepChooseType({ selected, onSelect }: StepChooseTypeProps) {
  return (
    <div role="radiogroup" aria-label="Honeytoken type" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {TOKEN_TYPES.map((type) => (
        <TokenTypeCard
          key={type}
          icon={TOKEN_TYPE_META[type].icon}
          title={TOKEN_TYPE_META[type].label}
          description={TOKEN_TYPE_DESCRIPTIONS[type]}
          selected={selected === type}
          onSelect={() => onSelect(type)}
        />
      ))}
    </div>
  );
}
