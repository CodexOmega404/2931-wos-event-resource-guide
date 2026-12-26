#!/usr/bin/env python3
"""Read the State 2931 calendar on wosguru.com/events and write data/calendar.json.

Usage:
  python3 tools/update_calendar.py            check the site and update data/calendar.json
  python3 tools/update_calendar.py --dry-run  report only

Exit codes: 0 = finished (read the report), 1 = the page could not be read safely.
On exit code 1 nothing is written, so the live page keeps its last good data.
"""
import datetime as dt
import hashlib
import html
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

STATE = '2931'
SITE = 'https://wosguru.com'
DATA = Path(__file__).resolve().parent.parent / 'data'
MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
# Calendar bars that share one event id on the site, told apart by their title.
TITLE_IDS = {
    'Pre-Transfer': 'transfer-pre',
    'Invitational Transfer': 'transfer-invite',
    'Transfer Opens': 'transfer-open',
    'Alliance Championship sign-up': 'ac-signup',
    'Alliance Championship battles': 'ac-battles',
}

SKIPPED = set()  # titles of events left out because they run in some states only


class PageError(Exception):
    pass


def fetch(path):
    request = urllib.request.Request(SITE + path, headers={
        'Cookie': f'wos_state={STATE}',
        'User-Agent': 'Mozilla/5.0 (compatible; event-guide-daily-check)',
    })
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=40) as response:
                return response.read().decode('utf-8')
        except OSError as error:
            if attempt == 2:
                raise PageError(f'could not open {path}: {error}')
            busy = getattr(error, 'code', None) == 429  # the site asks for a one-minute wait
            time.sleep(65 if busy else 5 * (attempt + 1))


def text(fragment):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', fragment))).strip()


def parse_day(value, near):
    """'21 Dec' -> date, in the year that puts it closest to `near`."""
    match = re.search(r'(\d{1,2}) ([A-Z][a-z]{2})', value.replace('\xa0', ' '))
    if not match or match[2] not in MONTHS:
        raise PageError(f'unreadable date: {value!r}')
    options = []
    for year in (near.year - 1, near.year, near.year + 1):
        try:
            options.append(dt.date(year, MONTHS.index(match[2]) + 1, int(match[1])))
        except ValueError:  # 29 Feb
            pass
    return min(options, key=lambda day: abs((day - near).days))


def section(page, name):
    match = re.search(rf'<!-- ev:{name} -->(.*?)<!-- /ev:{name} -->', page, re.S)
    if not match:
        raise PageError(f'section "{name}" is missing')
    return match[1]


def bars(block):
    found = []
    for tag in re.findall(r'<button[^>]*class="ev-bar[^>]*>', block):
        attr = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
        columns = re.search(r'grid-column:\s*(\d)\s*/\s*(\d)', attr.get('style', ''))
        if not columns or 'data-ev' not in attr or 'title' not in attr:
            raise PageError(f'unreadable calendar bar: {tag[:120]}')
        first, end = int(columns[1]), int(columns[2])
        if not 1 <= first < end <= 8:
            raise PageError(f'calendar bar outside the week: {tag[:120]}')
        title = html.unescape(attr['title'])
        if 'is-some' in attr['class'].split():  # runs in some states only, and the site doesn't say which
            SKIPPED.add(title)
            continue
        row = re.search(r'\br-([\w-]+)', attr['class'])
        event = TITLE_IDS.get(title) or (row[1] if row else attr['data-ev'])
        found.append((event, title, attr['data-ev'], first, end))
    return found


def parse_calendar(page, today):
    if f'href="/state/{STATE}"' not in section(page, 'me'):
        raise PageError(f'the page is not showing State {STATE}')

    weeks = re.split(r'(?=<div class="ev-wk[ "])', page)[1:]
    if not weeks:
        raise PageError('no calendar weeks found')
    mondays, dated, weekly = [], [], []
    for week in weeks:
        if re.match(r'<div class="ev-wk[^"]*is-weekly', week):
            weekly += bars(week)
            continue
        label = re.search(r'<span class="ev-dn[^"]*"[^>]*grid-column:1"[^>]*>(.*?)</span>', week)
        if not label:
            raise PageError('a calendar week has no start date')
        monday = parse_day(text(label[1]), today + dt.timedelta(days=7 * len(mondays)))
        if monday.weekday() != 0:
            raise PageError(f'calendar week starts on {monday}, which is not a Monday')
        mondays.append(monday)
        dated += [(monday, bar) for bar in bars(week)]
    if len(mondays) < 2 or not dated:
        raise PageError('the calendar is almost empty')
    if not mondays[0] <= today <= mondays[0] + dt.timedelta(days=6):
        raise PageError(f'the first week starts {mondays[0]}, but today is {today}')
    for before, after in zip(mondays, mondays[1:]):
        if (after - before).days != 7:
            raise PageError('calendar weeks are not consecutive')
    dated += [(monday, bar) for monday in mondays for bar in weekly]

    popups = {}
    for name, body in re.findall(r'<template id="evd-([\w-]+)"[^>]*>(.*?)</template>', page, re.S):
        ranges = []
        for item in re.findall(r'<li>(.*?)</li>', (re.search(r'<ul class="evd-dates">(.*?)</ul>', body, re.S) or [0, ''])[1]):
            days = [parse_day(part, today) for part in text(item).split(' to ')]
            ranges.append((days[0], days[-1]))
        guide = re.search(r'class="evd-guide" href="([^"]+)"', body)
        popups[name] = {'ranges': ranges, 'guide': guide[1] if guide else None}

    titles, guides, spans = {}, {}, {}
    for monday, (event, title, popup, first, end) in dated:
        titles[event] = title
        guides[event] = popups.get(popup, {}).get('guide')
        start = monday + dt.timedelta(days=first - 1)
        stop = monday + dt.timedelta(days=end - 2)
        spans.setdefault(event, []).append([start, stop, popup])
    runs = []
    for event, parts in spans.items():
        parts.sort(key=lambda part: part[0])
        merged = [parts[0]]
        for part in parts[1:]:
            touching = (part[0] - merged[-1][1]).days == 1 and part[0].weekday() == 0
            # Weekly and back-to-back events are listed as separate ranges in the popup.
            separate = any(start == part[0] for start, _ in popups.get(part[2], {}).get('ranges', []))
            if touching and not separate:
                merged[-1][1] = part[1]
            else:
                merged.append(part)
        for start, stop, popup in merged:
            if start == mondays[0]:  # may have begun before the first week shown
                for first_day, last_day in popups.get(popup, {}).get('ranges', []):
                    if last_day == stop and first_day < start:
                        start = first_day
            runs.append({'id': event, 'start': str(start), 'end': str(stop)})

    # Big dates beyond the four weeks shown (one card per event).
    for card in re.split(r'(?=<div class="ev-lt")', section(page, 'long'))[1:]:
        words = text(card)
        if 'Frostdragon Tyrant' in words:
            match = re.search(r'Expected (?:[A-Z][a-z]{2} )?(\d{1,2} [A-Z][a-z]{2})', words)
            if match:
                day = str(parse_day(match[1], today + dt.timedelta(days=60)))
                runs = [run for run in runs if run['id'] not in ('fdt', 'frostdragon')]
                runs.append({'id': 'frostdragon', 'start': day, 'end': day, 'expected': True})
                titles['frostdragon'], guides['frostdragon'] = 'Frostdragon Tyrant', '/frostdragon-tyrant'
    runs.sort(key=lambda run: (run['start'], run['end'], run['id']))

    big_dates = sorted(set(re.findall(r'class="ev-lk" href="(/[^"#]+)"', section(page, 'long'))))
    linked = big_dates + re.findall(r'href="(/[^"#]+)"', section(page, 'now'))
    due = sorted({link for link in linked if not link.startswith(('/shop', '/state', '/svs-intel', '/battleplan', '/frostdragon-intel'))})
    return {'weeks': [str(day) for day in mondays], 'runs': runs}, titles, guides, due


def facts_hash(page):
    """Fingerprint of a guide's summary and point values, ignoring its live statistics."""
    main = re.search(r'<main.*?</main>', page, re.S)
    body = re.sub(r'<(script|style|svg)\b.*?</\1>', '', main[0] if main else page, flags=re.S)
    lines = [text(line) for line in re.split(r'</(?:p|li|tr|h\d|div)>', body)]
    start = next((i for i, line in enumerate(lines) if line.endswith('Summary')), None)
    if start is None:
        return None
    summary = lines[start:start + 12]
    points = [line for line in lines if re.search(r'\d', line) and re.search(r'\bpoints?\b| per ', line)]
    return hashlib.sha256('\n'.join(summary + points).encode()).hexdigest()[:16]


def main():
    dry_run = '--dry-run' in sys.argv
    today = dt.datetime.now(dt.timezone.utc).date()
    calendar_file = DATA / 'calendar.json'
    old = json.loads(calendar_file.read_text('utf-8')) if calendar_file.exists() else {'runs': [], 'guideHashes': {}}
    events = json.loads((DATA / 'events.json').read_text('utf-8'))
    try:
        calendar, titles, guides, due = parse_calendar(fetch('/events'), today)
    except PageError as error:
        print(f'STOP: {error}\nNothing was changed.')
        return 1

    known_urls = {guide['url'].replace(SITE, '') for guide in events['guides'].values()}
    hashes, changed, unreadable = dict(old.get('guideHashes', {})), [], []
    for link in sorted(known_urls):
        try:
            value = facts_hash(fetch(link))
        except PageError:
            value = None
            unreadable.append(link)
        time.sleep(1)
        if value is None:
            # A page that never had a Summary section cannot be compared; one that lost it can no longer be read.
            if link in hashes and link not in unreadable:
                unreadable.append(link)
        elif hashes.get(link) != value:
            if link in hashes:
                changed.append(link)
            hashes[link] = value

    new_ids = {event: titles[event] for event in titles if event not in events['events']}
    span = lambda runs: {(run['id'], run['start'], run['end']) for run in runs if run['end'] >= calendar['weeks'][0]}
    before, after = span(old['runs']), span(calendar['runs'])

    print(f'State {STATE}, checked {today} (UTC)')
    print(f'Calendar runs: {len(calendar["runs"])}, weeks from {calendar["weeks"][0]}')
    for label, items in (('ADDED', after - before), ('REMOVED', before - after)):
        for item in sorted(items, key=lambda i: i[1]):
            print(f'  {label}: {item[0]} {item[1]} to {item[2]}')
    print('LEFT OUT (only in some states):', sorted(SKIPPED) or 'none')
    print('NEW EVENTS (need an entry in data/events.json):', new_ids or 'none')
    print('  guide pages:', {event: guides[event] for event in new_ids} or 'none')
    print('NEW GUIDE PAGES under Today or Big dates (need details):', [link for link in due if link not in known_urls] or 'none')
    print('CHANGED GUIDE PAGES (compare their facts with data/events.json):', changed or 'none')
    print('UNREADABLE GUIDE PAGES (keep current details):', unreadable or 'none')

    for run in calendar['runs']:
        if run['id'] in new_ids:
            run['title'] = new_ids[run['id']]

    if not dry_run:
        result = {'state': STATE, 'source': f'{SITE}/events', 'checked': str(today), **calendar, 'guideHashes': hashes}
        calendar_file.write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n', 'utf-8')
        print('Wrote data/calendar.json')
    return 0


if __name__ == '__main__':
    sys.exit(main())
