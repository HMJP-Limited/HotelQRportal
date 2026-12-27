-- Keep the lateral menu lookup as one function scan per supplying site.
-- Inlining the full recipe and shift plans caused multi-second JIT compilation
-- on every stock check. The setting is scoped to this function only.
ALTER FUNCTION store_supply28(text,text) SET jit = off;
