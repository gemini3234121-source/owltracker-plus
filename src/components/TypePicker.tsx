import { RESOURCE_TYPES } from "../features/resources/logic";
import type { ResourceType } from "../features/resources/types";
import { t } from "../strings";

interface Props {
  value: ResourceType;
  onPick: (type: ResourceType) => void;
}

/** Bar / number counter / checkbox. */
export function TypePicker({ value, onPick }: Props) {
  return (
    <div className="segmented" role="group">
      {RESOURCE_TYPES.map((type) => (
        <button key={type} type="button" aria-pressed={value === type} onClick={() => onPick(type)}>
          {t.typeLabel[type]}
        </button>
      ))}
    </div>
  );
}
