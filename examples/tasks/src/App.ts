import { html, ForEach } from "@arensky/server";
import { Item } from "./Item.ts";

export interface ListProps {
	items: () => unknown[];
	allCompleted: () => boolean;
	onToggleAll: (e: any) => void;
	onToggle: (e: any) => void;
	onRemove: (e: any) => void;
	onEdit: (e: any) => void;
	onEditKey: (e: any) => void;
	onCommit: (e: any) => void;
}

export function List({
	items,
	allCompleted,
	onToggleAll,
	onToggle,
	onRemove,
	onEdit,
	onEditKey,
	onCommit,
}: ListProps) {
	return html`
		<section class="main">
			<input id="toggle-all" class="toggle-all" type="checkbox" aria-label="Mark all as complete" checked=${allCompleted} onChange=${onToggleAll} />
			<ul class="todo-list">
				<${ForEach} each=${items}>
					${(item: any) => html`
						<${Item}
							item=${item}
							onToggle=${onToggle}
							onRemove=${onRemove}
							onEdit=${onEdit}
							onEditKey=${onEditKey}
							onCommit=${onCommit}
						/>
					`}
				</${ForEach}>
			</ul>
		</section>
	`;
}
