import os
from datetime import datetime
from typing import Literal

import psycopg
from psycopg.rows import dict_row

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:root@127.0.0.1:5432/avatar_db",
)


def connect():
    return psycopg.connect(DATABASE_URL, connect_timeout=5, row_factory=dict_row)


def ensure_schema() -> None:
    with connect() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS avatar_jobs (
                job_id TEXT PRIMARY KEY,
                job_type TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'processing',
                model TEXT,
                user_message TEXT,
                transcript TEXT,
                reply TEXT,
                expression TEXT,
                error_message TEXT,
                avatar_filename TEXT,
                avatar_content_type TEXT,
                avatar_data BYTEA,
                input_audio_filename TEXT,
                input_audio_content_type TEXT,
                input_audio_data BYTEA,
                driving_filename TEXT,
                driving_content_type TEXT,
                driving_data BYTEA,
                output_audio_filename TEXT,
                output_audio_content_type TEXT,
                output_audio_data BYTEA,
                output_video_filename TEXT,
                output_video_content_type TEXT,
                output_video_data BYTEA,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                completed_at TIMESTAMPTZ
            )
            """
        )
        connection.execute(
            """
            CREATE INDEX IF NOT EXISTS avatar_jobs_created_at_idx
            ON avatar_jobs (created_at DESC)
            """
        )


def check_connection() -> dict:
    try:
        with connect() as connection:
            row = connection.execute(
                "SELECT current_database() AS database_name"
            ).fetchone()
        return {"ready": True, "database": row["database_name"]}
    except psycopg.Error as exc:
        return {"ready": False, "error": str(exc)}


def create_job(
    job_id: str,
    job_type: str,
    *,
    model: str | None = None,
    user_message: str | None = None,
    avatar_filename: str | None = None,
    avatar_content_type: str | None = None,
    avatar_data: bytes | None = None,
    input_audio_filename: str | None = None,
    input_audio_content_type: str | None = None,
    input_audio_data: bytes | None = None,
    driving_filename: str | None = None,
    driving_content_type: str | None = None,
    driving_data: bytes | None = None,
) -> None:
    with connect() as connection:
        connection.execute(
            """
            INSERT INTO avatar_jobs (
                job_id,
                job_type,
                model,
                user_message,
                avatar_filename,
                avatar_content_type,
                avatar_data,
                input_audio_filename,
                input_audio_content_type,
                input_audio_data,
                driving_filename,
                driving_content_type,
                driving_data
            )
            VALUES (
                %s, %s, %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s, %s
            )
            """,
            (
                job_id,
                job_type,
                model,
                user_message,
                avatar_filename,
                avatar_content_type,
                avatar_data,
                input_audio_filename,
                input_audio_content_type,
                input_audio_data,
                driving_filename,
                driving_content_type,
                driving_data,
            ),
        )


def complete_job(
    job_id: str,
    *,
    transcript: str | None = None,
    reply: str | None = None,
    expression: str | None = None,
    output_audio_filename: str | None = None,
    output_audio_content_type: str | None = None,
    output_audio_data: bytes | None = None,
    output_video_filename: str | None = None,
    output_video_content_type: str | None = None,
    output_video_data: bytes | None = None,
) -> None:
    with connect() as connection:
        connection.execute(
            """
            UPDATE avatar_jobs
            SET
                status = 'completed',
                transcript = %s,
                reply = %s,
                expression = %s,
                output_audio_filename = %s,
                output_audio_content_type = %s,
                output_audio_data = %s,
                output_video_filename = %s,
                output_video_content_type = %s,
                output_video_data = %s,
                completed_at = NOW()
            WHERE job_id = %s
            """,
            (
                transcript,
                reply,
                expression,
                output_audio_filename,
                output_audio_content_type,
                output_audio_data,
                output_video_filename,
                output_video_content_type,
                output_video_data,
                job_id,
            ),
        )


def fail_job(job_id: str, error_message: str) -> None:
    with connect() as connection:
        connection.execute(
            """
            UPDATE avatar_jobs
            SET status = 'failed', error_message = %s, completed_at = NOW()
            WHERE job_id = %s
            """,
            (error_message, job_id),
        )


def complete_stream_job(job_id: str, audio_data: bytes) -> None:
    with connect() as connection:
        connection.execute(
            """
            UPDATE avatar_jobs
            SET
                status = 'completed',
                input_audio_filename = 'websocket-stream.pcm',
                input_audio_content_type = 'application/octet-stream',
                input_audio_data = %s,
                completed_at = NOW()
            WHERE job_id = %s
            """,
            (audio_data, job_id),
        )


def get_media(job_id: str, media_kind: Literal["audio", "video"]) -> dict | None:
    columns = {
        "audio": (
            "output_audio_filename",
            "output_audio_content_type",
            "output_audio_data",
        ),
        "video": (
            "output_video_filename",
            "output_video_content_type",
            "output_video_data",
        ),
    }
    filename_column, content_type_column, data_column = columns[media_kind]
    with connect() as connection:
        return connection.execute(
            f"""
            SELECT
                {filename_column} AS filename,
                {content_type_column} AS content_type,
                {data_column} AS data
            FROM avatar_jobs
            WHERE job_id = %s
            """,
            (job_id,),
        ).fetchone()


def get_job(job_id: str) -> dict | None:
    with connect() as connection:
        row = connection.execute(
            """
            SELECT
                job_id,
                job_type,
                status,
                model,
                user_message,
                transcript,
                reply,
                expression,
                error_message,
                avatar_filename,
                input_audio_filename,
                driving_filename,
                output_audio_filename,
                output_video_filename,
                OCTET_LENGTH(avatar_data) AS avatar_bytes,
                OCTET_LENGTH(input_audio_data) AS input_audio_bytes,
                OCTET_LENGTH(driving_data) AS driving_bytes,
                OCTET_LENGTH(output_audio_data) AS output_audio_bytes,
                OCTET_LENGTH(output_video_data) AS output_video_bytes,
                created_at,
                completed_at
            FROM avatar_jobs
            WHERE job_id = %s
            """,
            (job_id,),
        ).fetchone()
    return serialize_timestamps(row)


def list_history(limit: int) -> list[dict]:
    with connect() as connection:
        rows = connection.execute(
            """
            SELECT *
            FROM (
                SELECT
                    job_id,
                    COALESCE(transcript, user_message) AS user_text,
                    reply,
                    created_at
                FROM avatar_jobs
                WHERE status = 'completed'
                  AND reply IS NOT NULL
                  AND COALESCE(transcript, user_message) IS NOT NULL
                ORDER BY created_at DESC
                LIMIT %s
            ) recent_jobs
            ORDER BY created_at ASC
            """,
            (limit,),
        ).fetchall()
    return [serialize_timestamps(row) for row in rows]


def serialize_timestamps(row: dict | None) -> dict | None:
    if row is None:
        return None
    return {
        key: value.isoformat() if isinstance(value, datetime) else value
        for key, value in row.items()
    }
