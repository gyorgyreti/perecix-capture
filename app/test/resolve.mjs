// The sources are imported without an extension, as Vite wants it; Node needs to be told what that is.
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (name, context, next) => next(/^\.\.?\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
});
