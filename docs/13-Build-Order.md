# Build Order

What is left, in order. Each step says when it is finished.

1. **Release the project-documents work and the fixes from the hospital test build.**
   Finished when it is on master and an installed copy has updated itself.
2. **One large build without help.**
   - After: 1
   - Finished when a large brief gives a working app, with every task done or honestly reported, and nobody stepped in.
3. **Fix only what stopped step 2.**
   - After: 2
   - Finished when the same brief passes twice in a row.
4. **Use fewer tokens.** Measure step 3 first, then cut the largest part.
   - After: 3
   - Finished when the same build uses clearly fewer tokens and still passes.
5. **Test cloud roles with two real accounts.**
   - Can run at any time. It needs an owner account and an employee account.
6. **Split `orchestrator.ts` into smaller parts.**
   - After: 3, so that fixes and the split do not collide.
7. **Remove or merge older documents that repeat this set.**
   - Can run at any time.
