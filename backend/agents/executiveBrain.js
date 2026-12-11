"use strict";

function createExecutiveBrain({ orchestrator, master }) {
    return {
        status(ownerId) {
            const { worker, providers, registry, tasks } = orchestrator.status(ownerId);
            return { worker, providers, registry, tasks };
        },
        dispatch(ownerId, task, options) {
            return orchestrator.submit(ownerId, task, options);
        },
        command(ownerId, command) {
            return master.command(ownerId, command);
        },
        close() {
            master.close();
            orchestrator.close();
        }
    };
}

module.exports = { createExecutiveBrain };
