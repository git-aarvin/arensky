import { html } from "@arensky/server";

export interface InputProps {
	onAdd: (e: any) => void;
}

export function Input({ onAdd }: InputProps) {
	return html`
		<header class="header">
			<h1>tasks</h1>
			<input class="new-todo" placeholder="What needs to be done?" autofocus onKeyDown=${onAdd} />
		</header>
	`;
}
