# Marketplace: a plan, not a feature

Today extensions are installed from a folder. A marketplace would add the following, in this
order.

1. **A package format.** A compressed archive of the extension folder, with a size limit and the
   same manifest validation as today.
2. **A static index.** A signed JSON file in a public repository listing publisher, name, version,
   permissions, download address and SHA-256. No server to run, and every change is reviewable.
3. **Signatures.** Publishers sign packages; the application ships the index's public key and
   refuses anything whose signature or hash does not match.
4. **Updates.** Never silent when the permissions grow. A newer version with the same permissions
   keeps its grants; anything new is asked again.
5. **Removal.** The index can list withdrawn versions, which the application then disables.

Before any of this: review how much the worker sandbox can be trusted with code from strangers.
Installing from a folder assumes you have looked at what you install.
