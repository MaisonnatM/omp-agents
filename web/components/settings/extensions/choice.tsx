import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "../../form-field";

export function Choice({
	id,
	label,
	value,
	options,
	onChange,
	inline = false,
}: {
	id: string;
	label: string;
	value: string;
	options: { value: string; label: string }[];
	onChange: (value: string) => void;
	inline?: boolean;
}) {
	const control = (
		<Select
			value={value}
			onValueChange={(next) => {
				if (next !== null) onChange(next);
			}}
		>
			<SelectTrigger id={id} aria-label={inline ? label : undefined} className={inline ? "w-fit" : undefined}>
				<SelectValue>{options.find((option) => option.value === value)?.label ?? value}</SelectValue>
			</SelectTrigger>
			<SelectContent>
				{options.map((option) => (
					<SelectItem key={option.value} value={option.value}>
						{option.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
	return inline ? (
		control
	) : (
		<Field label={label} htmlFor={id}>
			{control}
		</Field>
	);
}
