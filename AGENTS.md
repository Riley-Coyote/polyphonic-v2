# Architecture rules

- Account exports keep resumable state in private account-portability storage, never credentials in job previews; bounded packaging and offset-checked uploads let retries reuse collected data.