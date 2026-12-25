import random
import time

import httpx

BASE_URL = "http://127.0.0.1:8000"

meeting_id = input("Enter meeting ID: ")

url = f"{BASE_URL}/meetings/{meeting_id}/transcript"

retries = 0
max_retries = 3

with httpx.Client(timeout=30) as client:
    for _ in range(200):
        try:
            response = client.get(url)

        except httpx.RequestError:
            retries += 1

            if retries > max_retries:
                print("Network retry limit reached")
                break

            delay = 2**retries + random.uniform(0, 1)

            print(f"Network error. Retrying in {delay:.1f}s")

            time.sleep(delay)
            continue

        if response.status_code in (429, 503):
            retries += 1

            if retries > max_retries:
                print("Retry limit reached")
                break

            retry_after = response.headers.get("Retry-After")

            delay = 2**retries + random.uniform(0, 1)

            if retry_after and retry_after.isdigit():
                delay = max(delay, int(retry_after))

            print(f"Temporarily delayed. Retrying in {delay:.1f}s")

            time.sleep(delay)
            continue

        response.raise_for_status()

        retries = 0

        data = response.json()

        print("Status:", data["status"])

        if data["status"] == "completed":
            print(data["text"])
            break

        if data["status"] == "failed":
            print("Transcription failed")
            break

        time.sleep(3)

    else:
        print("Polling limit reached. The job can be checked later.")
