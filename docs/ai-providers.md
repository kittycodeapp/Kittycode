# AI providers: a plan, not a feature

KittyCode contains no AI features and sends nothing anywhere. This is how an optional interface
could be added without changing that for people who do not want it.

## Rules

- Off until the user configures a provider. No default provider, no built-in key.
- Nothing is sent without an action by the user, and what will be sent is shown first: which
  files, which lines, to which address.
- Local models are first-class: a provider on `localhost` needs no account.
- Keys are kept in the system keychain, not in `settings.json`.
- Untrusted folders cannot configure or trigger a provider.

## Shape

```ts
interface AiProvider {
  id: string;
  /** Where requests go, shown to the user before the first one. */
  endpoint: string;
  complete(request: { messages: Message[]; signal: AbortSignal }): AsyncIterable<string>;
}
```

The request would be made in Rust, behind a command that checks trust and the configured address,
so that the content security policy of the web view stays as strict as it is. Extensions would not
get the interface without a permission of their own.
