import logging
import signal
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from training.services import scheduler

TICK_SECONDS = 20
logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = ("Runs the background jobs on the schedule in training/services/scheduler.py (JOBS), one at a time, and "
            "records each run. Runs until stopped; --once runs one pass and exits. The docker compose `scheduler` "
            "service runs this. Every job runs with --execute, so it sends real email: never point it at a copy "
            "of production data.")

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true', help='Run the jobs that are due now, then exit.')

    def handle(self, *args, once=False, **options):
        if once:
            self.report(scheduler.tick())
            scheduler.ping_heartbeat_url()
            return
        stopping = []
        # Docker stops a container with SIGTERM (Ctrl-C sends SIGINT): finish the job in hand, start no other, then
        # exit, so no run is cut off. A run cut off anyway (the process killed) blocks its job for scheduler.STALE_AFTER.
        for stop_signal in (signal.SIGTERM, signal.SIGINT):
            signal.signal(stop_signal, lambda *_: stopping.append(True))
        self.stdout.write('Scheduler started: ' + ', '.join(f'{name} ({job.describe()})'
                                                           for name, job in scheduler.JOBS.items()))
        while not stopping:
            close_old_connections()
            try:
                self.report(scheduler.tick(stopping=lambda: bool(stopping)))
                scheduler.ping_heartbeat_url()   # only after a pass that worked
            except Exception:  # e.g. the database is restarting; try again next tick
                logger.exception('Scheduler pass failed')   # to stderr, and to the error service when set up
            for _ in range(TICK_SECONDS):
                if stopping:
                    break
                time.sleep(1)
        self.stdout.write('Scheduler stopped.')

    def report(self, ran):
        if ran:
            self.stdout.write('Ran ' + ', '.join(ran))
